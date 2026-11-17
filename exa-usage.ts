import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getWebSearchConfigDir } from "./utils.ts";

/**
 * Local monthly counter for keyed Exa API searches.
 *
 * Only the direct API path bills an Exa account, so only calls that reached
 * `POST /search` with a resolved key are recorded here; the keyless MCP
 * transport is never counted. The counter is advisory: it mirrors what Exa
 * bills rather than replacing Exa's own accounting.
 *
 * The file holds flat month keys and nothing else:
 *   { "2026-11": 12, "2026-10": 240 }
 * The monthly budget comes from `exaUsageLimit` in web-search.json.
 */

export interface ExaUsageSnapshot {
	/** Local month bucket, e.g. `"2026-11"`. */
	month: string;
	used: number;
	limit: number;
	remaining: number;
	/** `used / limit`, or `0` when no limit is configured. */
	percent: number;
}

const DEFAULT_LIMIT = 1000;
const KEEP_MONTHS = 12;
const listeners = new Set<() => void>();

export function exaUsageFilePath(): string {
	return join(getWebSearchConfigDir(), "exa-api-usage.json");
}

export function currentMonthKey(date: Date = new Date()): string {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function normalizeCount(value: unknown): number {
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function readMonths(): Record<string, number> {
	const path = exaUsageFilePath();
	if (!existsSync(path)) return {};
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		// A corrupt counter must never break a search; start fresh this read.
		return {};
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
	const months: Record<string, number> = {};
	for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
		if (/^(?:\d{4})-(?:0[1-9]|1[0-2])$/.test(key)) months[key] = normalizeCount(value);
	}
	return months;
}

function writeMonths(months: Record<string, number>): void {
	try {
		writeFileSync(exaUsageFilePath(), JSON.stringify(months, null, 2) + "\n", "utf8");
	} catch {
		// Disk/permission problems only lose the tally, never the search.
	}
}

function prune(months: Record<string, number>): void {
	const keys = Object.keys(months).sort();
	for (const key of keys.slice(0, Math.max(0, keys.length - KEEP_MONTHS))) delete months[key];
}

function configuredLimit(): number {
	try {
		const raw = readFileSync(join(getWebSearchConfigDir(), "web-search.json"), "utf8");
		const value = (JSON.parse(raw) as { exaUsageLimit?: unknown }).exaUsageLimit;
		if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.floor(value);
	} catch {
		// Missing/invalid setting falls through to the default budget.
	}
	return DEFAULT_LIMIT;
}

export function getExaUsage(): ExaUsageSnapshot {
	const month = currentMonthKey();
	const used = normalizeCount(readMonths()[month]);
	const limit = configuredLimit();
	return {
		month,
		used,
		limit,
		remaining: Math.max(0, limit - used),
		percent: limit > 0 ? used / limit : 0,
	};
}

/** Records one billed Exa API request and returns the updated monthly total. */
export function recordExaApiRequest(): ExaUsageSnapshot {
	const months = readMonths();
	const month = currentMonthKey();
	months[month] = normalizeCount(months[month]) + 1;
	prune(months);
	writeMonths(months);
	const limit = configuredLimit();
	const used = months[month];
	const snapshot: ExaUsageSnapshot = {
		month,
		used,
		limit,
		remaining: Math.max(0, limit - used),
		percent: limit > 0 ? used / limit : 0,
	};
	for (const listener of listeners) {
		try {
			listener();
		} catch {
			// A failing status-bar update must not fail the search that reported it.
		}
	}
	return snapshot;
}

/** Subscribe to counter changes; returns an unsubscribe function. */
export function onExaUsageUpdate(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}