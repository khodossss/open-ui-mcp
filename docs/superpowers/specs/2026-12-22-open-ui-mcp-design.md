# open-ui-mcp — design

Date: 2026-12-22 · Status: draft for approval

## Intent

[21ar/open-ui](https://github.com/21ar/open-ui) is a library of ~2,700 recorded UI interactions from ~750 apps (shots, snippets, motion reels, storyboards, app sites), each with a generated `DESIGN.md` guide, tags and a machine index. Its `AI.md` tells agents how to use it, but today an agent has to clone a 5 GB repo or walk GitHub by hand.

**open-ui-mcp** makes that library usable from any AI coding agent: an MCP server that searches and serves Open UI entries, plus a skill that teaches the agent the workflow (find references → study them → adapt to the project's own components → test touch, keyboard, reduced motion). It is **published for other people**, so install has to be one line and the repo has to be clean about what it does and does not own.

## Goals

- One-line install in Claude Code (plugin marketplace), Codex (plugin), and any MCP client (`npx -y open-ui-mcp`).
- Agent can: search entries by text / tag / gesture / app / section; read an entry's guide and metadata; read an app's guide; list the tag taxonomy; get Swift source of a snippet; *see* a poster or storyboard frame as an image.
- Works on Windows, macOS, Linux, Node ≥ 20.
- First useful answer within ~30 s on a normal connection; afterwards answers from local cache, also offline.

## Non-goals

- No copy of upstream data or media in this repo or the npm package.
- No video decoding / frame extraction (no ffmpeg). Videos are returned as URLs.
- No web gallery, no writing back to upstream, no translation of Swift to other frameworks inside the server (that is the agent's job, guided by the skill).

## Anti-goals (failure even if it "works")

- The package ships upstream content (licensing — see Constraints).
- Tool results flood the agent's context (multi-KB JSON dumps per call).
- First call hangs for minutes or fails silently without saying why.

## Constraints

- **Upstream has no license**, and its records look like an export of a commercial catalog (Framer CMS fields, Gumlet video URLs, `Free`/`Pro` flags). Therefore: data is fetched at runtime from the public upstream repo, never vendored; README and NOTICE state that content belongs to its owners, link to upstream, and say the project is unaffiliated. Our own code: Apache-2.0 *(my call, same as the author's incognito-sql)*.
- Upstream is ~5 GB / ~30k files. Index files fetched: `guides/index.json` (0.7 MB) and `library/index/{shots,snippets,motion,storyboards,appsites,apps,tags}.json` (shots.json alone is 17 MB). Guides and images are fetched per request.
- Upstream changes daily (last update today). Paths and record shape may drift; parsing must tolerate missing fields.
- MCP over stdio, `@modelcontextprotocol/sdk` 1.x (current 1.32), `zod` for input schemas.

## Approaches considered

| | Picked? | Trade-off |
|---|---|---|
| **TypeScript, npm, `npx`** | **yes** (user's choice) | Widest reach for UI developers, Node is already installed; new stack for the author |
| Python, PyPI, `uvx` | no | Author's existing stack and release flow; fewer designers/front-end devs have uv |
| Skill only, no MCP | dropped | Agent would curl a 17 MB index itself — unreliable and context-heavy |

Data access inside the picked approach: runtime fetch + disk cache is the only option compatible with the license constraint and size.

## Design

### Data source and cache

- Source base: `https://raw.githubusercontent.com/21ar/open-ui/<ref>/`, `ref` default `main`.
- `OPEN_UI_SOURCE` env overrides it: either another base URL (fork, mirror, pinned commit) or a **local path** to a checkout/sparse checkout (then files are read from disk, no cache).
- Cache dir: OS cache dir (`%LOCALAPPDATA%\open-ui-mcp\Cache`, `~/Library/Caches/open-ui-mcp`, `$XDG_CACHE_HOME/open-ui-mcp`), override `OPEN_UI_CACHE_DIR`.
- Index files: cached with ETag; revalidated if older than 24 h (`OPEN_UI_TTL_HOURS`). If the network fails and a cached copy exists, use it and note "stale cache" in the result. If neither, the tool returns a clear error naming the URL.
- After download, the raw indexes are reduced to a compact catalog (one record per entry: id, section, title, app, category, tags, short description, guide path, media file list, snippet code length) and stored as `catalog.json` in the cache; later starts load only that.
- Guides (`DESIGN.md`) and images: fetched on demand, cached by path (immutable enough; same TTL rule).
- Load is lazy: the server starts instantly; the first tool call builds the catalog.

### Identifiers

Entry id = `<section>/<id>` exactly as in `guides/index.json` `entries` keys (e.g. `shots/2202`, `snippets/169`). Leading zeros preserved. Apps addressed by name as in `guides/index.json` `apps` keys (case-insensitive match accepted).

### Principle: rely on the original (author's direction)

The server is a thin, faithful gateway to upstream, not a re-interpretation of it:

- **Content is upstream's, verbatim.** Tool results are upstream files (`AI.md`, `APPS.md`, `browse/*.md`, `guides/**/DESIGN.md`, `library/index` records, media) with only one change: relative links are rewritten to absolute ones (`https://github.com/21ar/open-ui/blob/<ref>/…` for pages, raw URLs for media). No summaries or wording of our own in results.
- **Upstream's vocabulary and structure.** Section names (`shots`, `snippets`, `motion`, `storyboards`, `appsites`, `apps`), ids, the three mappings of `guides/index.json` (`apps`, `entries`, `images`) and the "section + ID together" rule from `AI.md` are used as-is in tool names, inputs and docs.
- **Upstream's lookup method is the tool flow.** `AI.md` steps 1–4 (apps/tags → app guide → entry guide → `library/index` record) map one-to-one onto tools.
- **Wording may be taken from upstream** (author's permission): skill, tool descriptions and README reuse `AI.md`/README phrasing directly, with attribution.
- Our own logic only where upstream has none: text **search** (upstream has tag pages but no search) and the cache.

### Tools

| Tool | Upstream source | Input | Output |
|---|---|---|---|
| `open_ui_guide` | `AI.md` | — | `AI.md` verbatim: the agent manual (lookup, "Turn a reference into working UI" table, Measurements, Completion). |
| `search` | `library/index/*.json` fields: `title`, `app`, `Category`, `Interaction`, `Short Description` | `query?`, `section?`, `tags?` (all must match, upstream `Interaction` values), `app?`, `category?`, `limit` (default 10, max 50) | Ranked list: `section/id`, title, app, tags, `Short Description`, guide path. Total match count. |
| `list_apps` | `APPS.md` (126 KB — too big to return whole) | `query?`, `category?`, `offset`, `limit` (default 50) | Matching rows of `APPS.md` verbatim (its own lines, links rewritten), with total count and next offset. |
| `list_tags` | `browse/tags.md` | — | `browse/tags.md` verbatim (gestures, components, effects with counts as upstream groups them). |
| `get_app` | `guides/index.json` → `apps[name]` → app `DESIGN.md` | `name` (case-insensitive) | App guide verbatim (priorities, recurring patterns, its entries as upstream lists them). |
| `get_entry` | `guides/index.json` → `entries["<section>/<id>"]` → entry `DESIGN.md` | `id` like `shots/2202` | Entry guide verbatim (Behavior, Video observations, Interaction anatomy, Implementation checks, Image references). |
| `get_record` | `library/index/<section>.json` | `id` | The raw upstream JSON record (AI.md step 4), minus bulky CMS noise (`Embed` HTML, Framer rich-text wrappers) — fields otherwise unchanged. |
| `get_snippet_code` | `source.swift` linked from the snippet guide | `id` (`snippets/…`) | Full Swift source verbatim, header line: upstream data, inspect before integrating (AI.md's own rule). |
| `get_image` | `library/<media[].file>`; `guides/index.json` `images` mapping for its image notes | `id`, `index` (0 = poster; storyboards: frame number) | MCP image content (base64) + the image's `DESIGN.md` notes verbatim. Refuse files > 5 MB with the link. |

Videos are not decoded: `get_entry`/`get_record` give the repo URL of `video.mp4`; the agent uses the entry's "Video observations" table, as upstream intends.

Ranking for `search` *(builder's call within this)*: token match over title (highest weight), `Interaction` tags, app, `Short Description`; ties by upstream section order.

### Skill (`open-ui`)

`plugin/skills/open-ui/SKILL.md` is built from upstream `AI.md` wording (author's permission), re-pointed from file paths to tools:

- Opening: upstream's own framing — "Use this collection to decide how an interface should respond to input. Start with the user's task and the target project's design system. Treat the archived examples as reference material."
- "Find a precise reference": AI.md steps 1–4, each step naming its tool (`list_apps`/`list_tags`/`search` → `get_app` → `get_entry` + `get_image` / `get_snippet_code` → `get_record`), including "Pick one close match … and one example that handles a different constraint" and "Preserve leading zeros in IDs".
- "Turn a reference into working UI": AI.md's decision table (State, Layout, Motion, Visual style, Accessibility, Resilience) and the swipe-selector example, as written.
- Measurements: one line + pointer to `open_ui_guide` for the full section (keeps the skill short; the server serves it live).
- "Completion": AI.md's paragraph as written, plus "link the examples you used" from upstream README's agent prompt.
- Attribution line: adapted from 21ar/open-ui `AI.md`, with link.

Trigger description: designing or implementing an interaction, animation, gesture, transition, onboarding, carousel, etc., or when the user mentions Open UI.

### Packaging

```
open-ui-mcp/
├─ package.json            name open-ui-mcp, bin open-ui-mcp, type module, engines node>=20, files: dist only
├─ src/                    server.ts (entry, stdio), source.ts (fetch/cache/local), catalog.ts (reduce + search), tools/*.ts, links.ts (rewrite)
├─ test/                   vitest; fixtures = small hand-made subsets of upstream JSON/MD
├─ plugin/
│  ├─ .claude-plugin/plugin.json
│  ├─ .codex-plugin/plugin.json
│  ├─ .mcp.json            { "open-ui": { "command": "npx", "args": ["-y", "open-ui-mcp"] } }
│  └─ skills/open-ui/SKILL.md
├─ .claude-plugin/marketplace.json
├─ .github/workflows/ci.yml   typecheck, lint, test on ubuntu/windows/macos
├─ README.md               what it is, install per client, tools, env vars, content notice
├─ LICENSE (Apache-2.0), NOTICE (content ownership + upstream link)
└─ docs/superpowers/specs/  this file
```

Layout mirrors the author's incognito-sql plugin (root marketplace pointing at `./plugin`).

### Testing

- Unit: catalog reduction from fixtures, search ranking/filters, id normalization, link rewriting, cache TTL/ETag/offline fallback (fetch mocked).
- Integration: spawn server over stdio with `OPEN_UI_SOURCE` = fixture directory, call every tool through the SDK client.
- Live smoke (opt-in, `npm run smoke`): real upstream, `search "carousel"` → `get_entry` → `get_image`.

### Publishing

Built and verified locally. Creating the public GitHub repo and `npm publish` are done only after the author confirms (outward-facing). npm name `open-ui-mcp` is free as of 2026-12-22.

### Settled after builder check

- **Skill text** reuses upstream `AI.md` wording with attribution (author's permission, superseding the earlier "write from scratch" call). Upstream data and media are still never vendored.
- **Media source:** only files inside the upstream repo (`library/…` paths from `media[].file`). Never fetch from third-party CDNs (Gumlet, Framer) even though records carry those URLs; if a repo file is missing, return "not available" plus the GitHub link.
- **Identity:** GitHub `khodossss/open-ui-mcp`, unscoped npm `open-ui-mcp`, author `khodossss`. npm login happens at publish time.
- **Releases:** first release is a manual `npm publish` (needed anyway before npm trusted publishing can be set up). One source of version: `package.json`; a `scripts/sync-version` step writes it into both plugin manifests and the marketplace. `.mcp.json` pins the exact version (`npx -y open-ui-mcp@<version>`), so a bad publish does not reach installed plugins until they update the plugin.
- **Snippet code / Pro content (author's decision):** `get_snippet_code` returns the **full** code — the snippet's `source.swift` from the upstream repo (fallback: the record's `Pro` field, then `Code`). All 169 snippets carry a truncated `Free` version and a full `Pro` version upstream; we serve the full one because upstream hosts it publicly. README/NOTICE state that code and media are served as-is from 21ar/open-ui, belong to their owners, and that rights holders can ask for removal (issue link); the package ships an empty `denylist.json` (entry ids / app names) that the server honours, so a removal request is a one-line patch release.

## Left to the builder

- Library choices beyond SDK + zod (cache-dir helper, test runner details, linter).
- Search scoring details, output wording, exact caps.
- Whether `list_tags` grouping is derivable from upstream (`interaction_groups`, `browse/tags.md`); flat list is acceptable.

## Calls I made (not discussed)

- Media only from the upstream repo; exact-version pin in `.mcp.json`; `get_record` strips `Embed` HTML and Framer wrappers.
- Project lives in `c:\program1\open-ui` (current empty folder), package/repo name `open-ui-mcp`.
- Apache-2.0 for own code; NOTICE for upstream content.
- Codex plugin manifest included alongside Claude Code.
- Default ref `main` rather than a pinned commit (fresh data; pin via `OPEN_UI_SOURCE`).
