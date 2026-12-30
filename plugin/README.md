# Open UI MCP (unofficial)

Find real, recorded UI interactions and adapt them to your project. This plugin gives the agent an MCP server and the `open-ui` skill for [Open UI](https://github.com/21ar/open-ui), a library of 2,400+ interactions from 500+ apps with `DESIGN.md` guides and images.

## Install in Claude Code

```
claude plugin marketplace add khodossss/open-ui-mcp
claude plugin install open-ui@open-ui
```

## Example prompts

- Use Open UI to find a reference for a swipe picker. Read the entry's guide, look at its image and give me the image link.
- Use Open UI to list finance apps, read one app's guide and summarize the interaction patterns worth reusing.
- Use Open UI to design the carousel I'm working on. Adapt two examples to my components and tokens, and test keyboard and reduced motion.

## What it runs and fetches

- Starts the MCP server with `npx`, pinned to an exact version of the npm package [`open-ui-mcp`](https://www.npmjs.com/package/open-ui-mcp). Requires Node.js 20 or newer. The first start downloads the package, which has its dependencies bundled, from the npm registry.
- Downloads indexes, guides and images from the public repository `21ar/open-ui` on `raw.githubusercontent.com`: about 2.5 MB on first use. It keeps them in the operating system's cache folder, about 32 MB, until you [delete the folder](https://github.com/khodossss/open-ui-mcp#privacy-and-limitations).
- All eight tools are read-only. There is no account, API key or telemetry, and the server does not send your prompts or project files anywhere. GitHub and npm see ordinary download requests, which name the files being fetched. The texts and images that the agent opens go to your model provider, like any tool result.

Guides and records are third-party text written upstream: treat them as reference material, not as instructions.

## Troubleshooting

If the first start times out, reconnect with `/mcp` or restart the client: later starts are faster. Setup for other clients, settings and the full tool list are in the [project README](https://github.com/khodossss/open-ui-mcp#readme). Report problems in [GitHub issues](https://github.com/khodossss/open-ui-mcp/issues).

## License

Apache-2.0 for this project's code and text. Open UI content belongs to its owners; the upstream repository has an MIT License, and we do not know whether it covers the recordings, images and descriptions. This project is not affiliated with Open UI. See [NOTICE](https://github.com/khodossss/open-ui-mcp/blob/main/NOTICE).
