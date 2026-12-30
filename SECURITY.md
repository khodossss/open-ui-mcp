# Security

## Report a vulnerability

Use [Report a vulnerability](https://github.com/khodossss/open-ui-mcp/security/advisories/new). The report is private. Please do not open a public issue.

Fixes go into the newest version. Older versions are not supported.

## What the server can do

- It runs on your computer, started by your MCP client, and talks to it over stdio. It opens no port.
- Its eight tools only read. It writes to its own cache folder and nowhere else.
- It downloads files over HTTPS from `raw.githubusercontent.com`, or from the address you set in `OPEN_UI_SOURCE`. It has no account, key or telemetry.
- `npx` downloads the package from npm. The Claude Code and Codex plugins pin an exact version.

## What to watch

**The guides, records and images come from [21ar/open-ui](https://github.com/21ar/open-ui), which we do not control.** The server passes them to your agent, marks guides, records and image notes as reference material, and leaves the `Prompt` field out of records. Text in them could still try to instruct the agent. The skill and the server cannot prevent this fully:

- keep the usual permission prompts of your agent on;
- review the code it writes, as you would without references;
- for a fixed state of the library, point `OPEN_UI_SOURCE` to a commit you have looked at.
