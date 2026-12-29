# Changelog

Only versions with a GitHub release are listed. Details and checksums are in the [releases](https://github.com/khodossss/open-ui-mcp/releases).

## [0.2.2](https://github.com/khodossss/open-ui-mcp/releases/tag/v0.2.2) · 2026-12-25

### Changed

- The first start is faster: `npx` installs one package instead of 96. The median time to a connected server was 8.7 s, against 27.8 s for 0.2.1, in five starts of each version on one Windows 11 PC.

### Added

- The licenses of the eight bundled packages, in `dist/THIRD_PARTY_LICENSES`.

## [0.2.1](https://github.com/khodossss/open-ui-mcp/releases/tag/v0.2.1) · 2026-12-25

### Added

- The name `io.github.khodossss/open-ui-mcp` for the MCP Registry.
- Readable titles for all eight tools. They are marked as read-only and non-destructive.
- A README for the plugin: what it runs, what it downloads, troubleshooting.

### Changed

- The skill description starts with when to use it, so Claude Code opens the skill more often for UI requests.
- When the only image of an entry does not show the interaction, the skill tells the agent to pick another entry or to use the guide and the video.
