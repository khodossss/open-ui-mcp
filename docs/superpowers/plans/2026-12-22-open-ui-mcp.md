# open-ui-mcp Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** npm package `open-ui-mcp` (stdio MCP server) + Claude Code / Codex plugin with skill `open-ui`, serving 21ar/open-ui content verbatim at runtime.

**Architecture:** `Source` reads upstream files (raw GitHub with disk cache + ETag + TTL + offline fallback, or a local checkout). `Catalog` reduces `library/index/*.json` into a compact searchable list and per-section cleaned records, cached on disk. Tool handlers are plain async functions over a `Ctx`; `server.ts` registers them on `McpServer`.

**Tech Stack:** Node ≥ 20 (global `fetch`), TypeScript (ESM, `tsc`), `@modelcontextprotocol/sdk` 1.x, `zod`, `vitest`.

**Spec:** `docs/superpowers/specs/2026-12-22-open-ui-mcp-design.md`

## Global Constraints

- Upstream content never stored in this repo or package; test fixtures are synthetic, in upstream's shape.
- Default raw base `https://raw.githubusercontent.com/21ar/open-ui/main/`, link bases `https://github.com/21ar/open-ui/blob/main/` (pages) and raw base (media: png, jpg, jpeg, gif, webp, svg, mp4, swift).
- Env: `OPEN_UI_SOURCE` (URL or local path), `OPEN_UI_CACHE_DIR`, `OPEN_UI_TTL_HOURS` (default 24).
- Media only from upstream repo paths `library/<media[].file>` — never `url`/`source_url` CDNs.
- Entry ids `<section>/<id>` as in `guides/index.json` `entries`; sections `shots, snippets, motion, storyboards, appsites`.
- Tool text = upstream text verbatim except link rewriting; our additions limited to headers/footers pointing to other tools.
- Images > 5 MB refused with link. Version single source `package.json`; `.mcp.json` pins `open-ui-mcp@<version>`.
- License Apache-2.0; NOTICE on upstream content; empty `denylist.json` honoured.

## Review Focus

- First call with no network and no cache → clear error naming the URL (Task 2 test).
- Network fails but cache exists → served, marked stale (Task 2 test).
- Paths with spaces / `%20` (`library/by-app/LG Electronics/…`) → correct raw URL (Task 1 test).
- Id without leading zeros (`shots/16`) → resolves to `shots/0016` (Task 4 test).
- Unknown app / id → error with near matches, not a crash (Task 4 test).

---

### Task 1: Scaffold, config, link rewriting

**Files:** `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `src/config.ts`, `src/links.ts`, `test/links.test.ts`, `test/config.test.ts`

**Produces:**
- `loadConfig(env: NodeJS.ProcessEnv, platform?: NodeJS.Platform, home?: string): Config` — `Config { source: {kind:'remote', rawBase:string} | {kind:'local', root:string}; links: {rawBase:string; blobBase:string}; cacheDir:string; ttlMs:number }`
- `toRepoPath(href: string, fromFile: string): string | null` (null for absolute URLs / anchors), `repoUrl(repoPath: string, links): string`, `rewriteLinks(md: string, fromFile: string, links): string` (handles `](…)` and `src="…"`, keeps `#anchors`, decodes then per-segment encodes).

- [ ] Tests: `rewriteLinks('[a](../../shots/0016/DESIGN.md)', 'guides/apps/bevel/DESIGN.md')` → blob `guides/shots/0016/DESIGN.md`; `src="../../../library/by-app/LG%20Electronics/x/image-0.png"` → raw `library/by-app/LG%20Electronics/x/image-0.png`; `browse/tags.md#x` keeps anchor; `https://…` untouched. Config: Windows default cacheDir under `LOCALAPPDATA\open-ui-mcp\Cache`; `OPEN_UI_SOURCE=C:\x` → local; URL source raw.githubusercontent `/o/r/ref/` → blobBase `https://github.com/o/r/blob/ref/`.
- [ ] Implement, `npx vitest run` passes, commit.

### Task 2: Source (fetch, cache, local)

**Files:** `src/source.ts`, `test/source.test.ts`

**Produces:** `class Source { constructor(cfg: Config, fetchImpl?: typeof fetch); text(path): Promise<Fetched<string>>; bytes(path): Promise<Fetched<Buffer>>; }`, `Fetched<T> { data:T; stale:boolean }`, `class SourceError extends Error`.

Cache layout: `<cacheDir>/<sha1(rawBase)[0:12]>/<repoPath>` + `<file>.meta.json` `{etag, fetchedAt}`. Fresh (< ttl) → disk; else conditional GET (`If-None-Match`); 304 → touch meta; network error/5xx with cache → `stale:true`; 404 → `SourceError("Not found in Open UI: <url>")`; no cache + failure → `SourceError` naming URL and cause.

- [ ] Tests (mock fetch): fresh hit makes no request; expired sends If-None-Match and 304 reuses; network error with cache → stale; network error no cache → throws with URL; local source reads file.
- [ ] Implement, pass, commit.

### Task 3: Catalog and records

**Files:** `src/catalog.ts`, `src/records.ts`, `src/denylist.ts`, `denylist.json`, `test/fixtures/repo/**` (synthetic), `test/catalog.test.ts`

**Produces:**
- `SECTIONS = ['shots','snippets','motion','storyboards','appsites'] as const`
- `CatalogEntry { key, section, id, title, app, category, tags:string[], description, guide:string|null, media:string[] /* repo paths library/... */ }`
- `Catalog { entries: CatalogEntry[]; byKey: Map; apps: Record<string,string> /* guides apps */; images: Record<string,string>; stale:boolean }`
- `buildCatalog(indexes: Record<Section, any[]>, guides: GuidesIndex, deny: Denylist): Catalog`
- `cleanRecord(rec: any): any` — drops `Embed`, `Embed Visible`, `Shot Player`, `player.style`; Framer-wrapped strings (`[1,[` JSON) → their `code` string if present.
- `class CatalogStore { constructor(source, cfg); get(): Promise<Catalog> /* lazy, single in-flight */; record(key): Promise<any|null> }` — writes `catalog.json` and `records/<section>.json` into the cache dir; rebuilds when older than ttl.
- `search(cat, {query?, section?, tags?, app?, category?, limit=10}): {total, results: CatalogEntry[]}` — score: title token 3, tag 2, app 2, description 1; all filter tags must match (case-insensitive); tie → section order, then key.
- `resolveKey(cat, id): string | null` (exact, case-insensitive section, numeric id equality), `suggest(cat, id): string[]`.

- [ ] Tests on fixtures: catalog has 5 sections' entries; denylisted key absent; `cleanRecord` strips Embed and unwraps Pro to code; search "carousel" ranks shot with title hit first; `tags:['Swipe','Tap']` filters; `resolveKey('shots/16')` → `shots/0016`.
- [ ] Implement, pass, commit.

### Task 4: Tools + server

**Files:** `src/tools.ts`, `src/server.ts`, `src/cli.ts`, `test/server.test.ts`

**Produces:** `createServer(ctx: Ctx): McpServer`; `Ctx { cfg, source, store }`. Tools (names/inputs per spec): `open_ui_guide`, `search`, `list_apps`, `list_tags`, `get_app`, `get_entry`, `get_record`, `get_snippet_code`, `get_image`. Errors → `{isError:true, content:[text]}`. Stale data → trailing line `(served from cache; upstream unreachable)`.

- `list_apps`: rows of APPS.md tables, Icon column dropped, filter `query` (substring of app name) / `category` (exact, case-insensitive), `offset`, `limit` 50.
- `get_entry`: guide rewritten + footer: record via `get_record`, images with indices for `get_image`, video raw URL, `get_snippet_code` hint for snippets.
- `get_snippet_code`: `<dir of first media>/source.swift`; fallback record `Code`.
- `get_image`: images = media not ending `.mp4`/`.swift`; returns image content + image notes guide (`images[file]`) rewritten.

- [ ] Integration test via `InMemoryTransport` + `Client` with `OPEN_UI_SOURCE` = fixtures: each tool returns expected snippets of text; `get_image` returns `type:'image'`; unknown id → isError with suggestion.
- [ ] Implement, `npm run build` and `node dist/cli.js` starts, commit.

### Task 5: Plugin, skill, docs, CI

**Files:** `plugin/.claude-plugin/plugin.json`, `plugin/.codex-plugin/plugin.json`, `plugin/.mcp.json`, `plugin/skills/open-ui/SKILL.md`, `.claude-plugin/marketplace.json`, `scripts/sync-version.mjs`, `README.md`, `LICENSE`, `NOTICE`, `.github/workflows/ci.yml`

- [ ] SKILL.md from AI.md wording mapped to tools (spec "Skill" section), attribution link.
- [ ] `sync-version` writes package version into 3 manifests and `.mcp.json` pin; `npm run sync-version` idempotent.
- [ ] README: what/why, install (Claude Code marketplace, Codex, generic MCP JSON), tools table, env vars, content notice.
- [ ] Live smoke `npm run smoke` against real upstream: search "carousel" → get_entry → get_image.
- [ ] `npm pack --dry-run` lists only dist, README, LICENSE, NOTICE, denylist.json; commit.
