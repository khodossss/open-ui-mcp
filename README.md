<h1 align="center"><picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme:dark)" srcset="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/banner-dark.svg">
  <source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/banner-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/banner-animated-dark.svg">
  <img src="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/banner-animated-light.svg" width="100%" alt="Open UI MCP, unofficial. Give your AI agent better design taste">
</picture></h1>

<p align="center"><a href="https://www.npmjs.com/package/open-ui-mcp"><img src="https://img.shields.io/npm/v/open-ui-mcp?label=npm&amp;color=C2186A" alt="npm version"></a>
<a href="#quick-start"><img src="https://img.shields.io/badge/works_with-Claude_Code_%7C_Codex_%7C_MCP-C2186A" alt="works with: Claude Code | Codex | MCP"></a>
<a href="#unofficial-and-whose-work-this-is"><img src="https://img.shields.io/badge/project-unofficial-555555" alt="project: unofficial"></a>
<a href="https://github.com/khodossss/open-ui-mcp/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-555555" alt="license: Apache-2.0"></a></p>

**Designers use references. Why shouldn't your AI agent?**

With Open UI MCP, Claude Code, Codex and other agents look at how real apps solved a problem before they design your screen. They search [Open UI](https://github.com/21ar/open-ui), a collection of 2,400+ recorded interactions from 500+ apps, read the written guides and look at still images, then build the idea with your components and your colors.

<p align="center"><b><a href="https://khodossss.github.io/open-ui-mcp/">▶ Try the interactive demo</a></b> · <a href="#quick-start">Quick start</a> · <a href="#how-it-works">How it works</a> · <a href="#privacy-and-limitations">Privacy</a></p>

## From three real apps to one screen

<p align="center"><a href="https://khodossss.github.io/open-ui-mcp/"><picture>
  <source media="(prefers-reduced-motion: reduce) and (max-width: 600px)" srcset="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/demo-narrow-cover.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/demo-cover.png">
  <source media="(max-width: 600px)" srcset="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/demo-narrow.gif">
  <img src="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/demo.gif" width="100%" alt="Three references, one original design. FocusPomo: the picture grows with the value. Nike Run Club: the number bounces and settles. Stoic: the scale moves, the marker stays. Lines lead from each to its part of a new reading app screen: a growing stack of books, the minutes, and a ruler.">
</picture></a></p>

<p align="center"><b><a href="https://khodossss.github.io/open-ui-mcp/">▶ Try the interactive demo</a></b><br><sub>Opens in your browser. Nothing to install, no sign-up.</sub></p>

The task: a daily goal picker for a reading app. The agent picked three entries and took one idea from each:

- **FocusPomo:** the picture grows with the value → a stack of books
- **Nike Run Club:** the number bounces and settles → the minutes
- **Stoic:** the scale moves, the marker stays → a ruler you drag and flick

The ideas are theirs. The design is yours.

<sub>Real search results and a real, working page. We chose the task and drew the ideas ourselves. [How it was made, and what is real](https://github.com/khodossss/open-ui-mcp/blob/main/docs/demo/reading-goal/README.md)</sub>

> **Good to know:** it is free and needs no account or API key. Reading references uses extra tokens of your agent ([how much](#privacy-and-limitations)).
> The first search downloads about 2.5 MB from GitHub and keeps about 32 MB on your disk. Your prompts and files are not sent to GitHub or to us.

## Quick start

You need Node.js 20 or newer. The commands are the same in PowerShell and bash.

### Claude Code

```sh
claude plugin marketplace add khodossss/open-ui-mcp
claude plugin install open-ui@open-ui
```

Check it with `claude mcp list`. You should see `plugin:open-ui:open-ui … Connected`.

### Codex

```sh
codex plugin marketplace add khodossss/open-ui-mcp
codex plugin add open-ui@open-ui
```

Both install the server and a skill that tells the agent when to look for references. Start a new session afterwards.

<details>
<summary><b>Update to a new version</b></summary>

<br>

```sh
# Claude Code
claude plugin marketplace update open-ui
claude plugin update open-ui@open-ui

# Codex
codex plugin marketplace upgrade open-ui
```

Start a new session afterwards.

</details>

<details>
<summary><b>Cursor, VS Code and other MCP clients</b></summary>

<br>

Add a stdio server to the MCP config of your client:

```json
{
  "mcpServers": {
    "open-ui": { "command": "npx", "args": ["-y", "open-ui-mcp"] }
  }
}
```

In VS Code's `mcp.json` the top-level key is `servers`, not `mcpServers`.

This adds the server only. To add the skill, run this in your project:

```sh
npx skills add khodossss/open-ui-mcp
```

</details>

<details>
<summary><b>The first start times out</b></summary>

<br>

The first start downloads the npm package. It took 2 to 20 seconds in our Windows tests, and clients usually give up after 30. Reconnect the server or restart the client: later starts are faster. In Claude Code, reconnect with `/mcp` or raise the limit with the environment variable `MCP_TIMEOUT`, in milliseconds, for example `60000`.

</details>

## Try it

Ask for a screen the way you usually do, and say that you want references:

> Use Open UI to design the swipe picker I'm working on. Find two relevant examples and read their guides and images. Then adapt the ideas to my own components. Check the result on a phone, without a mouse and with animations off. Name the two recordings you used.

The agent should call `search`, `get_entry` and `get_image`, and name the examples by their ten-digit codes, such as `1743457924`.

**More ideas**

- "Find three ways apps confirm a dangerous action. Which one fits my settings page?"
- "How do finance apps let people enter an amount? Show me the links before you build."
- "My bottom sheet feels cheap. Find two good ones and tell me what they do that mine does not."

## How it works

1. **You ask for a screen.** The agent searches the library by words, app, category or tag. If no entry has one of the words, the server names it.
2. **It reads the guide of an entry:** the gesture, what moves, what stays, how it settles.
3. **It looks at a still image,** usually the first frame, and gives you a link to the recording. The server does not play video to the agent.
4. **It writes your version** with your own components and tokens.

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme:dark)" srcset="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/architecture-narrow-dark.svg">
  <source media="(max-width: 600px)" srcset="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/architecture-narrow-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/architecture-wide-dark.svg">
  <img src="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/architecture-wide-light.svg" width="100%" alt="Your agent talks over stdio to Open UI MCP. Both run on your computer. Open UI MCP downloads indexes, guides and images from the public repository 21ar/open-ui on GitHub. Search runs on your computer.">
</picture>

<details>
<summary><b>All eight tools, read-only</b></summary>

<br>

| Tool | What it returns |
|---|---|
| `search` | Entries that match words, `section`, `tags`, `app` or `category`, and the words that no entry has |
| `get_entry` | The guide of an entry, its images, a link to the video |
| `get_image` | The first frame or another image of an entry |
| `get_app` | The design guide of an app |
| `list_apps` | Apps, with filters and pages |
| `list_tags` | Interaction tags with counts |
| `get_record` | The metadata of an entry, without the `Prompt` field, player code, links to personal profiles and media host addresses |
| `open_ui_guide` | This project's manual for agents, the same text as the skill |

</details>

<details>
<summary><b>Settings</b></summary>

<br>

| Variable | Default | Purpose |
|---|---|---|
| `OPEN_UI_SOURCE` | `21ar/open-ui`, branch `main` | A raw base URL of a fork or a pinned commit, or a path to a local copy |
| `OPEN_UI_CACHE_DIR` | The cache folder of your system | Where downloads are kept |
| `OPEN_UI_TTL_HOURS` | `24` | How long a downloaded file counts as fresh |

The default folders are `%LOCALAPPDATA%\open-ui-mcp\Cache`, `~/Library/Caches/open-ui-mcp` and `~/.cache/open-ui-mcp`. If GitHub cannot be reached, the server answers from the cache and says so.

</details>

## Privacy and limitations

**The server has no account, no telemetry and no backend of ours.** It runs on your computer.

- **What it downloads:** the package from npm, then indexes, guides and images from `raw.githubusercontent.com`. Both see ordinary download requests, which name the files.
- **What it keeps:** the downloads, in a cache folder on your computer (the path is under Settings). The cache has no size limit and does not delete anything by itself. To clear it, close your MCP client and delete the folder. The next search downloads what it needs again.
- **What it does not send:** your prompts, your code and your searches.
- **What your model provider gets:** your agent sends it what the tools return, as always. That includes the texts and images from Open UI that the agent opens.
- **Extra tokens:** in our small test on one task with Claude Sonnet, before the skill was rewritten in 0.2.3, sessions that used the skill cost about $0.12, and sessions without the plugin about $0.07 (four and two runs).
- **Text from outside:** the guides are written by Open UI, not by you. The server marks them as reference material, not as instructions.

**What to expect**

- **It gives ideas, not finished designs.** We have not measured whether or how often the result is better.
- **The agent does not watch the recordings.** It gets a written guide and, for most entries, one image: the first frame, which may come before the interaction starts. The link to the video is for you.
- **It covers interactions**, such as gestures, transitions and controls. Not illustrations, and not whole brand styles.

## Unofficial, and whose work this is

**This project is not made by Open UI and not affiliated with it** or with any app in the library. The recordings, the guides and the apps belong to their owners. The Open UI repository has an MIT License. We do not know whether it covers the recordings, images and descriptions in the library. This package contains none of its data: your copy downloads it from the public repository. See [NOTICE](https://github.com/khodossss/open-ui-mcp/blob/main/NOTICE).

Take ideas, not branding, text or artwork.

**Do you hold rights to an entry?** [Open an issue](https://github.com/khodossss/open-ui-mcp/issues).

## Documentation

- [Interactive demo](https://khodossss.github.io/open-ui-mcp/) and [how it was made](https://github.com/khodossss/open-ui-mcp/blob/main/docs/demo/reading-goal/README.md)
- [With and without references](https://github.com/khodossss/open-ui-mcp/blob/main/docs/demo/README.md): three examples. In our own view, references helped in two and made one page worse
- [Changelog](https://github.com/khodossss/open-ui-mcp/blob/main/CHANGELOG.md) · [Contributing](https://github.com/khodossss/open-ui-mcp/blob/main/CONTRIBUTING.md) · [Security](https://github.com/khodossss/open-ui-mcp/blob/main/SECURITY.md)
- Listed on [Glama](https://glama.ai/mcp/servers/khodossss/open-ui-mcp), [MCPRush](https://mcprush.com/khodossss/open-ui-for-ai-agents-mcp) and [Serverdex](https://serverdex.io/server/io-github-khodossss-open-ui-mcp)

[![open-ui-mcp MCP server](https://glama.ai/mcp/servers/khodossss/open-ui-mcp/badges/score.svg)](https://glama.ai/mcp/servers/khodossss/open-ui-mcp)

[Apache-2.0](https://github.com/khodossss/open-ui-mcp/blob/main/LICENSE) for the code and text of this project.

## More from the author

Made by [Alexander Khodos](https://github.com/khodossss). Other open-source tools for AI agents:

<table>
<tr>
<td align="center" valign="top" width="33%"><a href="https://github.com/khodossss/live-agent-review"><img src="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/projects/live-agent-review.svg" width="64" height="64" alt=""><br><b>Live Agent Review</b></a><br>Write and review code at the same time.</td>
<td align="center" valign="top" width="33%"><a href="https://github.com/khodossss/incognito-sql"><img src="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/projects/incognito-sql.svg" width="64" height="64" alt=""><br><b>Incognito SQL</b></a><br>Give AI access to your database. Choose what it can see.</td>
<td align="center" valign="top" width="33%"><a href="https://github.com/khodossss/ps5-remoteplay-mcp"><img src="https://raw.githubusercontent.com/khodossss/open-ui-mcp/main/docs/img/projects/ps5-remoteplay-mcp.svg" width="64" height="64" alt=""><br><b>PS5 Remote Play MCP</b></a><br>Give your AI agent a controller. Unofficial.</td>
</tr>
</table>
