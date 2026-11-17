# pi-web-access-exa — install on another Pi machine

A fork of [`pi-web-access`](https://github.com/nicobailon/pi-web-access) (v0.44.0, MIT) with four additions:

| Addition | What it does |
|---|---|
| **`exaapi` / `examcp` providers** | The two Exa transports as separate provider ids, so both can be configured at once. `exa` keeps its original key-then-MCP behavior. |
| **Monthly Exa API counter** | Footer status bar shows `Exa API 3/1000 Nov`, colored at 80%/100% of budget. Counts only successful keyed `POST /search` calls; MCP never counts. Config: `exaUsageLimit` (default 1000). Stored in `exa-api-usage.json`. |
| **`code_search` tool** | Exa's `get_code_context_exa` MCP tool — code examples and API docs from the free keyless tier. |
| **`examcp` fetch provider** | Placed directly after `http`: when your own fetch is blocked by Cloudflare/bot checks, Exa reads the page via `web_fetch_exa`. Gated by `fetchRouting.allowRemoteHostedProviders`. |
| **`exa-search` skill** | Bundled at `skills/exa-search/` and declared in the `pi` manifest, so every machine that installs the package gets it. Canonical call templates (required identifier first), an Exa error-triage table, transport-selection guidance, and counter/config reference — same shape as the `web-research` skill it complements. |

Everything else — every other provider, the curator, extraction, GitHub/YouTube/PDF handling — is unchanged upstream code.

## Install

**1. Remove the stock extension first** (both register `web_search`, so running them together is a conflict):

```bash
pi remove npm:pi-web-access
```

**2. Install this fork:**

```bash
pi install git:github.com/phoenixmarines/pi-web-access-exa
```

Pi clones the repo and installs its npm dependencies automatically — no `node_modules` in the repo, nothing else to copy.

Prefer a local copy instead (offline, e.g. from a zip of this folder):

```bash
pi install /path/to/pi-web-access-exa
```

A local folder is **not** dependency-installed by Pi, so run `npm install --omit=dev` inside it first — otherwise Pi fails with `Cannot find module 'p-limit'`. (`node_modules/` is gitignored, so a fresh clone always needs this step only for local installs.)

**Never install both at once.** Pi rejects the overlap: `Tool "web_search" conflicts with …` — the stock extension and the fork register the same tools, so step 1 above is mandatory, not optional.

**3. Restart Pi.**

## Configure

Copy the template and add your own key (get one at <https://dashboard.exa.ai/api-keys>):

```bash
cp web-search.example.json ~/.pi/agent/web-search.json   # then edit in exaApiKey
```

```json
{
  "exaApiKey": "exa-...",
  "exaUsageLimit": 1000,
  "workflow": "none",
  "searchRouting": { "providers": ["examcp", "exaapi", "duckduckgo"], "fallbackOn": ["quota", "transient", "network"] },
  "fetchRouting": { "allowRemoteHostedProviders": true }
}
```

- `searchRouting` = **MCP first (free)**, direct API only after a `quota`/`transient`/`network` failure such as a 429, then DuckDuckGo as a safety net.
- `fetchRouting.allowRemoteHostedProviders` is required for the `examcp` page-read fallback; enabling it also unlocks the other remote-hosted fetchers (Jina Reader etc.), which only run if the earlier ones fail. Pin an explicit `fetchRouting.providers` list if you want to exclude them.
- Per-call override still works: `web_search({ provider: "exaapi" })`.
- Omit `exaApiKey` and `examcp` runs alone — free, keyless.

## Verify after restart

1. Status bar shows `Exa API 0/1000 <Month>` (per-machine counter — it does not sync between PCs).
2. `code_search({ query: "React useEffect cleanup examples" })` returns code blocks with sources.
3. Plain `web_search` returns an `## Exa MCP` section only; the `## Exa API` section appears only when MCP failed and the API fallback ran.
4. `/skill:exa-search` loads the bundled skill (it also appears in the startup skill list next to your existing skills).

## Keeping it in sync with upstream

Upstream updates are **not** automatic — this is a fork of a patched 0.44.0. To rebase onto a newer upstream release:

```bash
git remote add upstream https://github.com/nicobailon/pi-web-access.git
git fetch upstream
git cherry-pick <our-commits>   # or re-apply the feature patch:
git checkout pristine-tag -- .  # start from new upstream
git apply /path/to/pi-web-access-exaapi-examcp.patch
```

The feature patch lives in the original machine's `~/.pi/agent/backups/pi-web-access-exaapi-examcp.patch` and is reproducible here as `git diff <pristine-commit> HEAD`.

> Note: `dist/index.js` is the built bundle Pi actually loads (see `pi.extensions` in `package.json`), so any re-apply must touch both the `.ts` sources **and** the bundle — the patch does both.