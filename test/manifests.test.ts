import { describe, expect, it } from "vitest";
import fs from "node:fs";

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8"));

describe("release manifests", () => {
  const { version } = read("package.json");
  it("carry package.json's version (run npm run sync-version)", () => {
    expect(read("plugin/.claude-plugin/plugin.json").version).toBe(version);
    expect(read("plugin/.codex-plugin/plugin.json").version).toBe(version);
    expect(read(".claude-plugin/marketplace.json").plugins[0].version).toBe(version);
    expect(read("plugin/.mcp.json").mcpServers["open-ui"].args).toEqual(["-y", `open-ui-mcp@${version}`]);
  });
  it("ship an empty denylist shape", () => {
    expect(read("denylist.json")).toEqual({ entries: expect.any(Array), apps: expect.any(Array) });
  });
});
