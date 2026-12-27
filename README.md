# open-ui-mcp

<p align="center"><img src="docs/media/hero.svg" width="100%" alt="open-ui-mcp: Open UI for AI agents"></p>

**Open UI for AI agents.** An MCP server and an agent skill for [Open UI](https://github.com/21ar/open-ui), a library of 2,400+ recorded UI interactions from 500+ apps. Your agent searches it, reads the `DESIGN.md` guides, looks at the images, and adapts the pattern to your project's own components and design tokens.

Everything is served live from [21ar/open-ui](https://github.com/21ar/open-ui): this package contains no Open UI data. See [NOTICE](NOTICE).

## With and without Open UI

Same short prompt, same model (Claude Haiku), one run each: left without Open UI, right with open-ui-mcp.

<p align="center"><img src="docs/demo/tabs/compare.gif" width="560" alt="Tab bar: left without Open UI, a flat bar; right with open-ui-mcp, a floating bar with a sliding pill"></p>

<p align="center"><img src="docs/demo/goal/compare.gif" width="560" alt="Daily goal step: left without Open UI, overlapping digits mid-swipe; right with open-ui-mcp, a clean tick slider"></p>

Prompts, sources and a third run where Open UI did not help: [docs/demo](docs/demo/).

## Install

You need Node.js 20 or newer. Pick **one** option, then start a new session in your client.

### Claude Code

Installs the MCP server and the `open-ui` skill together. Run in a terminal:

```
claude plugin marketplace add khodossss/open-ui-mcp
claude plugin install open-ui@open-ui
```

Check it: `claude mcp list` shows `plugin:open-ui:open-ui … Connected`.

### Codex

Also installs both. Run in a terminal:

```
codex plugin marketplace add khodossss/open-ui-mcp
codex plugin add open-ui@open-ui
```

### Any other MCP client

Add a stdio server to the client's MCP config:

```json
{
  "mcpServers": {
    "open-ui": { "command": "npx", "args": ["-y", "open-ui-mcp"] }
  }
}
```

In VS Code's `mcp.json` the top-level key is `servers` instead of `mcpServers`.

This installs the server only, which is enough to search and read references. To add the skill as well, run this in your project:

```
npx skills add khodossss/open-ui-mcp
```

The skill does not install the server: it needs one of the setups above.

### If the first start times out

The first start downloads the npm package, which took 2–20 seconds in our Windows tests, depending on how busy the machine was. A slow network or disk can still exceed a client's startup timeout (30 seconds in Claude Code and Codex). Reconnect the server or restart the client: later starts are faster. In Claude Code, reconnect with `/mcp`, or raise the limit with the `MCP_TIMEOUT` environment variable (milliseconds, e.g. `60000`).

## Glama listing

[![open-ui-mcp MCP server](https://glama.ai/mcp/servers/khodossss/open-ui-mcp/badges/score.svg)](https://glama.ai/mcp/servers/khodossss/open-ui-mcp)

open-ui-mcp is listed in the [Glama MCP directory](https://glama.ai/mcp/servers/khodossss/open-ui-mcp).

## Try it

Start with one reference:

> Use Open UI to find a reference for a swipe picker. Search, read the entry's guide by its ID, look at its image, and give me the image link.

The agent should call `search`, `get_entry` and `get_image`, and answer with a ten-digit ID such as `1814184799` and an image link that opens in a browser. The first search also downloads the Open UI index (about 21 MB).

Most entries have one image, the first frame of the recording, and it may come before the interaction starts. If it does not show the component, open the video linked in the guide or ask for another entry.

Then use it in your project:

> Use Open UI to design the swipe picker I'm working on. Find two relevant examples, study their guides and images, identify the trigger, what stays anchored and how the transition settles, then adapt them to my components and tokens. Test touch, keyboard and reduced motion, and link the examples you used.

## Tools

| Tool | What it returns (from upstream) |
|---|---|
| `open_ui_guide` | `AI.md`, the agent manual |
| `search` | Entries matching words, `section`, `tags`, `app`, `category` |
| `list_apps` | Rows of `APPS.md`, filtered and paged |
| `list_tags` | `browse/tags.md`, the interaction tags with counts |
| `get_app` | An app's `DESIGN.md` guide |
| `get_entry` | An entry's `DESIGN.md` guide, plus image indices, video link and record pointer |
| `get_record` | The entry's record from `library/index`, without player HTML |
| `get_image` | An entry's poster or other image, with its image notes |

Entries are identified by upstream's ten-digit reference codes, e.g. `1641945550`. Legacy section/ID ids such as `shots/2202` still resolve; missing leading zeros are tolerated. Sections are read from upstream's `guides/index.json`, so a collection added or removed upstream does not break the server.

## How it works

<p align="center"><img src="docs/media/how-it-works.svg" width="100%" alt="Your agent talks MCP over stdio to open-ui-mcp, which caches a catalog and fetches files from 21ar/open-ui on GitHub on demand"></p>

- The first call downloads the upstream indexes (about 21 MB), builds a compact catalog and caches it; later calls answer from the cache. Guides and images are fetched on demand and cached too.
- Cached files are revalidated with ETags after 24 hours. If GitHub is unreachable, cached data is served and the answer says so.
- Media comes only from the upstream repository, never from third-party CDNs listed in the records.

| Variable | Default | Purpose |
|---|---|---|
| `OPEN_UI_SOURCE` | `https://raw.githubusercontent.com/21ar/open-ui/main/` | Another raw base URL (a fork or a pinned commit), or a path to a local checkout |
| `OPEN_UI_CACHE_DIR` | OS cache dir (`%LOCALAPPDATA%\open-ui-mcp\Cache`, `~/Library/Caches/open-ui-mcp`, `~/.cache/open-ui-mcp`) | Where downloads and the catalog are kept |
| `OPEN_UI_TTL_HOURS` | `24` | How long cached files count as fresh |

## Development

`npm run build` bundles the npm dependencies into `dist/`, so they are `devDependencies`: a dependency fix reaches users only with a new release of this package.

```
npm install
npm test            # unit + integration tests on synthetic fixtures
npm run build
npm run smoke       # live check against the real upstream repository
```

Release:

1. On a release branch, bump `version` in `package.json` and run `npm run sync-version`: `package-lock.json`, the plugin manifests, the marketplace, the `.mcp.json` pin and `server.json` follow it.
2. In a clean clone of that commit, run `npm ci`, `npm run typecheck`, `npm test`, `npm run build` and `npm pack`. Install the resulting `.tgz` in an empty folder and check it: `node scripts/smoke.mjs <folder>/node_modules/open-ui-mcp/dist/cli.js`.
3. Publish that same file, `npm publish ./open-ui-mcp-<version>.tgz`, so nothing is rebuilt. Check that `npm view open-ui-mcp version` shows the new version.
4. Only then merge into `main`, with a merge commit: the plugin installs from `main` and pins the exact npm version, so an earlier merge breaks new installs.
5. Tag the released commit `v<version>` and attach the `.tgz` to the GitHub release.
6. Run `mcp-publisher publish` to send `server.json` to the [MCP Registry](https://registry.modelcontextprotocol.io).

Run `npx open-ui-mcp@<version>` from outside this repository. Inside it, when the version equals the one in `package.json`, npx takes the checkout for the installed package and fails with "not recognized" or "not found".

## Content and removal requests

Open UI content and the apps shown in it belong to their owners; the upstream repository states no license, and this project is not affiliated with Open UI or any app in it. Rights holders can ask for an entry or app to be removed by [opening an issue](https://github.com/khodossss/open-ui-mcp/issues); removals go into [`denylist.json`](denylist.json) and ship in the next release.

## Discover

- [MCPRush](https://mcprush.com/khodossss/open-ui-for-ai-agents-mcp)
- [Serverdex](https://serverdex.io/server/io-github-khodossss-open-ui-mcp)

## License

Apache-2.0 for this project's code and text. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
