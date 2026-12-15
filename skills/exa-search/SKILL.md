---
name: exa-search
description: Research guidance for the pi-web-access-exa fork — canonical templates and the pre-send checklist for web_search, code_search, source_check, fetch_content and get_search_content; responseId paging; fetch modes; the Exa-specific transports (exaapi vs examcp), the monthly Exa API usage counter, and diagnosing Exa routing, key, and rate-limit errors; plus the smallest config surface. Use whenever researching a topic, verifying a claim, fetching web pages, or troubleshooting a tool error (429, "No query provided", invalid provider, route exhausted). Also use before any proposed change to web-search.json — agents must not edit that file.
---

# Exa search (pi-web-access-exa)

> **Read this first:** two rules beat everything below:
> 1. **Fill the template, don't build args from scratch** — required identifier
>    FIRST (`query`/`queries` | `url`/`urls` | `claim`), optional config second.
> 2. **Two consecutive failures on the same tool = STOP.** Diff your emitted
>    arguments against the template, fix once, retry once — then switch tool
>    or report to the user.
> 3. **NEVER write `~/.pi/agent/web-search.json`.** It is human-owned: it holds
>    the Exa API key and the routing policy. Another agent rewrote it once and
>    silently replaced the free `examcp`-first route with a quota-spending one —
>    the ids were all valid, so nothing errored and only a diff caught it. Treat
>    the file as read-only: do not edit it, do not print it (`exaApiKey` lives
>    there), and if a config change looks needed, give the user the exact JSON
>    to apply themselves.

## The two Exa transports

| Provider id | Transport | Cost | Needs |
|---|---|---|---|
| `examcp` | `https://mcp.exa.ai/mcp` (`web_search_exa` / `web_search_advanced_exa`) | free keyless tier | nothing |
| `exaapi` | `POST https://api.exa.ai/search` | your Exa account quota (default budget 1000/mo) | `exaApiKey` |
| `exa` | whichever applies: keyed API if a key resolves, else MCP | — | — |
| `code_search` tool | MCP `get_code_context_exa` | **free — never counted** | nothing |

Default behavior is `searchRouting`, not a provider pick: **`examcp` first,
`exaapi` only after a `quota`/`transient`/`network` failure (429, 5xx,
timeout), `duckduckgo` as final safety net.** So a normal search spends nothing
and you never choose a transport manually. Per-call override is for intent,
not error recovery:

- `provider: "exaapi"` — when you need what only the API has: `category` as a
  real filter, `exaBaseUrl` gateways, account-quota volume, or MCP is 429ing.
- `provider: "examcp"` — force the free path (e.g. protect a tight quota).
- `provider: "exa"` — legacy combined behavior (key if present, else MCP).

## Canonical call templates

Copy these shapes; only substitute values. Required identifier FIRST:

```ts
// web_search — query/queries is mandatory; omit `provider` to use the routing default
web_search({ queries: ["angle one", "angle two", "angle three"] })
// transport override — query still present:
web_search({ queries: ["..."], provider: "exaapi" })

// code_search — `query` is REQUIRED (no default), numResults optional 1..20 (default 8)
code_search({ query: "pandas merge two dataframes on different keys" })
code_search({ query: "asyncio.gather exception handling", numResults: 10 })

// fetch_content — url/urls mandatory; the Exa page-read fallback is automatic
fetch_content({ url: "https://example.com/page" })
fetch_content({ urls: ["https://a.com", "https://b.com"] })                  // parallel
fetch_content({ url: "...", mode: "answer", prompt: "the fact?" })           // answer mode

// source_check — claim mandatory
source_check({ claim: "the assertion to verify" })

// get_search_content — responseId AND scope are BOTH mandatory; findText/findMode
// are modifiers, never the payload (findText alone fails with "No query/URL specified")
get_search_content({ responseId: "abc123", queryIndex: 0, offset: 0, limit: 30000 })
get_search_content({ responseId: "abc123", urlIndex: 0, findText: ["phrase"] })
```

**Pre-send checklist (every call, ~1 second):**
0. **Verify the RENDERED argument block, not your intent.** Three agents each
   burned 3-4 failed rounds because they *meant* to send `queries` while the
   block actually contained only `provider`/`proxy`/`numResults`. Read the
   literal arguments you are about to send: if the token `query`/`queries`
   (or `url`, `claim`, `responseId`+scope) is not visibly present, the call
   will fail — do not send it. Intent does not count; emitted text does.
1. Required identifier literally present? (`query`/`queries` | `query` for
   `code_search` | `url`/`urls` | `claim`)
2. Is optional config (`provider`, `numResults`, `category`, `proxy`) *added
   to* a complete payload — or did it *replace* the payload? Config never
   substitutes for the identifier. `provider`/`proxy` are schema-optional, so
   an override-only block passes validation and fails at runtime.
3. Any placeholders (`"null"`, `""` where a value is required)? Omit the field.

**Recovery shape after `No query provided` / `No URL provided` — MINIMAL first
retry.** Emit ONLY the identifier (plus at most `numResults`) and nothing else.
The optional fields are the known drop trigger, so leave them out until a
minimal call succeeds, then add options back one at a time. Your default
routing already picks the transport (`examcp` → `exaapi` → `duckduckgo`), so
`provider` is almost never needed, and `proxy: ""` only when the user gave you
a proxy for this task.

## Research habits

- **2-4 varied angles per search.** Vary scope, framing, and recency across
  the angles — never near-identical rephrasings. This form is the most
  reliable; a single `query` is the weaker fallback.
- **Emit at most ONE `web_search` per tool block** — the tool already searches
  all queries concurrently (up to 3). Repeating a search in one parallel block
  triggers a serialisation glitch where calls arrive empty or duplicated (a
  malformed batch can burn ~32 wasted calls). Recovery: stop batching, wait a
  turn, retry as a SINGLE call with the `queries` array.
- `numResults`: 5-8 is plenty for research; 20 is rarely worth it.
- `recencyFilter: "month"|"year"` for version / current-state questions.
- `workflow: "summary-review"` (or `"auto-summary"`) for a curated summary;
  default `"none"` is fine for normal research.
- **Page, don't re-search.** Every `web_search` / `source_check` /
  `fetch_content` response carries a `responseId`; re-read stored content with
  `get_search_content({ responseId, queryIndex|urlIndex, offset, limit })` or
  `findText` instead of running the search again. `findText` is
  case-insensitive exact-substring scoped to ONE stored query/URL — pick a
  short phrase known to appear within a single result.
- Tool roles at a glance: `web_search` = find pages; `source_check` = evidence
  + citations for one claim; `fetch_content` = read a page live;
  `get_search_content` = re-read what a previous call stored (no new network
  search).
- `fetch_content` modes: `readable` (default) for pages, `answer` with a
  `prompt` to extract a specific fact from the fetched content only, `raw` for
  exact bytes. `redirects: "same-origin"` for untrusted URLs; `timestamp`/
  `frames` extract video frames; `auth` selects a cookie-authenticated
  profile.

## Writing code queries (`code_search`)

Describe the code you want the way you'd ask a colleague — library + operation
+ context, not keywords:

```ts
code_search({ query: "React useEffect cleanup function example" })          // good
code_search({ query: "pandas merge two dataframes on different keys" })     // good
code_search({ query: "pandas" })                                            // too vague
```

Results come back as numbered sections (title / URL / code) plus a source
list, **inline only — no `responseId`**, so they cannot be paged with
`get_search_content`. Everything the tool returns is in that one response;
quote from it rather than re-running the search. Empty result set → broaden
the phrasing (name the API, not the symptom) and retry once.

## Error triage — message → cause → fix

| Error | Cause | Fix |
|---|---|---|
| `Exa API key not configured. Add "exaApiKey" … "exaapi"` | explicit `exaapi` (or keyed `exa`) with no usable key | switch to `examcp`, or add `exaApiKey` to `web-search.json` and restart |
| `No query provided` / `No URL provided` | **field-drop**: optional fields (`provider`/`proxy`) replaced the payload | minimal retry: identifier ONLY (see Recovery shape), then re-add options one at a time |
| `No query specified` / `No URL specified` from `get_search_content` | `responseId` given but no scope — `findText` alone is not a payload | add `queryIndex` (search/source_check response) or `urlIndex` (fetch response) |
| `Exa credential resolution failed: environment-empty` | config uses `"$EXA_API_KEY"` but the var is unset — explicit sources do **not** fall back to MCP | export the var (or use a literal key); restart |
| `Exa MCP rate limit reached (429)` | free-tier throttle | if routed (`searchRouting`), it falls back automatically — read the next error instead of retrying; as an explicit `examcp` call, switch to `exaapi` or wait |
| `provider … contains an invalid provider: exaapi` | running session predates a config/bundle change (old provider registry) | **restart Pi**; don't retry, every search will fail the same way |
| `Configured search routing exhausted` | every route entry failed; the list shows `provider [class]: message` per attempt | act on the classes: `quota` → use `exaapi` or wait, `credential` → fix key, `network` → report |
| `Exa MCP fallback failed: …` (in a fetch error) | `web_fetch_exa` couldn't read the blocked page either | try another provider or report; the line above it holds the original block reason |
| `DuckDuckGo bot check (HTTP 202)` | DDG throttled by its bot check | routed (`searchRouting`) falls back on its own — as an explicit call, switch provider; never retry DDG repeatedly |
| `Search API key not found` / `Brave/Parallel … key not found` | named provider has no credential — credential checks can run BEFORE the query check, so this error doesn't prove a query was supplied | report to the user (add the key to `web-search.json` or the env var); don't retry that provider |
| `402 Payment Required` | out of Exa credits | tell the user to add credits — don't retry |
| `Exa code search returned no results` | query too narrow for Exa's code index | rephrase with library + operation, retry once |

## Escalation ladder (hard rules)

1. First failure → triage table → fix → retry ONCE as one clean call.
2. Second failure on the SAME tool → stop. Diff emitted arguments against the
   canonical template field by field. No third attempt until the diff shows it.
3. Third failure → abandon the tool: switch tool (`code_search` ⇄
   `web_search` ⇄ `source_check` ⇄ `fetch_content` are independent) or report
   the exact error string plus your diagnosis. Never loop silently.
4. **On any tool error:** fix the parameters, then retry ONCE as one clean,
   fully-populated call. Never emit repeated or empty parallel calls as
   retries — a malformed batch wastes quota and hides the real error.

## Monthly Exa API counter

The status bar shows `Exa API 12/1000 Nov` — **keyed API requests this
calendar month**, colored at 80% (warning) and 100% (error), hidden entirely
when no key is configured.

- Counts **only successful `POST /search`** calls: `exaapi`, keyed `exa`,
  `auto` falling through to the API. **MCP searches and `code_search` never
  count.**
- Budget is `exaUsageLimit` (default 1000). Storage:
  `~/.pi/agent/exa-api-usage.json` (twelve monthly buckets; per machine — it
  does not sync across PCs).
- Over budget is advisory, not a lockout: Exa bills server-side; treat the
  counter as an early warning and check your Exa dashboard for ground truth.

## Config reference

**The config file is read-only for agents.** Never edit `web-search.json` and never echo it (the Exa key is in it) — see rule 3 at the top. To request a change, print the desired JSON and let the user apply it. Config is cached in-process, so a user-applied change needs a Pi restart.


`~/.pi/agent/web-search.json` (Windows: `C:\Users\<user>\.pi\agent\web-search.json`):

```json
{
  "exaApiKey": "exa-...",
  "exaUsageLimit": 1000,
  "workflow": "none",
  "searchRouting": { "providers": ["examcp", "exaapi", "duckduckgo"], "fallbackOn": ["quota", "transient", "network", "empty"] },
  "fetchRouting": { "allowRemoteHostedProviders": true }
}
```

- **Config is cached in-process → restart Pi after every change.** The
  "invalid provider" error is what a stale session looks like.
- `allowRemoteHostedProviders: true` is what enables the `examcp` page-read
  fallback (and the other remote-hosted fetchers, which only run later in the
  chain). Without it, `examcp` is filtered out of `fetchRouting.providers`.
- `code_search` follows `webSearch.enabled`; rename via
  `toolNames.codeSearch`, disable via `tools.codeSearch.enabled: false`.
- Fetch order: **your own HTTP fetch first → `examcp` (Exa reads the blocked
  page) → the rest.** Cloudflare/bot-check pages are recoverable, so the chain
  reaches Exa instead of erroring.
- Config keys beyond Exa: `braveApiKey` / `parallelApiKey` (env fallbacks
  `BRAVE_API_KEY`, `PARALLEL_API_KEY`) and the `provider` config default
  override; `proxy` is rarely needed. Results cache:
  `~/.pi/agent/web-search-cache/`. When a config change looks needed, print
  the exact JSON and let the user apply it — never edit the file.

## Known quirks (context for diagnosing)

- Exa hides `get_code_context_exa` and `web_search_advanced_exa` from its
  default `tools/list`; this fork scopes every MCP request with `?tools=`, so
  both still execute. Integrations that rely on the default list see them as
  "removed" — that is a listing artifact, not a dead tool.
- `web_search_exa`'s live schema marks `objective` as required; the fork does
  not send it and Exa accepts the call anyway.
- `exa-usage.json` counts are local to each machine and never reconcile with
  Exa's own dashboard (other tools/keys spending the same account aren't seen).
- Rebased onto upstream 0.48.0: the fork loads `./index.ts` directly (`dist/`
  is not built or committed), so there is no bundle to double-edit. See
  `INSTALL.md` for the porting recipe.
- Upstream 0.46+ added its own keyed **`exa`** fetch provider (billed per
  page). Ours, `examcp`, is the free MCP path — complementary, not a duplicate.
- In tool calls, `provider` is a comma-separated **string** since 0.45
  (`"exaapi,examcp"`); config arrays still work as documented above.