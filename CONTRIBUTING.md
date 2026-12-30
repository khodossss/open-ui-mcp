# Contributing

Bug reports, ideas and pull requests are welcome. For a larger change, please open an issue first.

- **An entry is wrong or missing:** the library is [21ar/open-ui](https://github.com/21ar/open-ui), and this project does not edit it.
- **You hold rights to an entry and want it removed:** [open an issue](https://github.com/khodossss/open-ui-mcp/issues) with its ten-digit code or the name of the app.
- **A security problem:** see [SECURITY.md](SECURITY.md).

Do not add recordings, images or guides from Open UI to this repository.

## Development

`npm run build` bundles the npm dependencies into `dist/`, so they are `devDependencies`: a dependency fix reaches users only with a new release of this package.

```sh
npm install
npm test            # unit + integration tests on synthetic fixtures
npm run build
npm run smoke       # live check against the real upstream repository
```

Run `npx open-ui-mcp@<version>` from outside this repository. Inside it, when the version equals the one in `package.json`, npx takes the checkout for the installed package and fails with "not recognized" or "not found".

Entries are identified by upstream's ten-digit reference codes, for example `1641945550`. Older ids such as `shots/2202` still work. The sections are read from upstream's `guides/index.json`, so a collection added or removed there does not break the server.

## Release

1. On a release branch, bump `version` in `package.json` and run `npm run sync-version`: `package-lock.json`, the plugin manifests, the marketplace, the `.mcp.json` pin and `server.json` follow it. The same command copies `guide.md` into the skill, so edit the guide, not `SKILL.md`. Add the version to `CHANGELOG.md`.
2. In a clean clone of that commit, run `npm ci`, `npm run typecheck`, `npm test`, `npm run build` and `npm pack`. Install the resulting `.tgz` in an empty folder and check it: `node scripts/smoke.mjs <folder>/node_modules/open-ui-mcp/dist/cli.js`.
3. Publish that same file, `npm publish ./open-ui-mcp-<version>.tgz`, so nothing is rebuilt. Check that `npm view open-ui-mcp version` shows the new version.
4. Only then merge into `main`, with a merge commit: the plugin installs from `main` and pins the exact npm version, so an earlier merge breaks new installs.
5. Tag the released commit `v<version>` and attach the `.tgz` to the GitHub release.
6. Run `mcp-publisher publish` to send `server.json` to the [MCP Registry](https://registry.modelcontextprotocol.io).
