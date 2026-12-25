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
  it("carry package.json's version in package-lock.json", () => {
    const lock = read("package-lock.json");
    expect(lock.version).toBe(version);
    expect(lock.packages[""].version).toBe(version);
  });
  it("describe this npm package in server.json for the MCP Registry", () => {
    const pkg = read("package.json");
    const server = read("server.json");
    expect(server.name).toBe(pkg.mcpName);
    expect(server.name).toMatch(/^io\.github\.khodossss\//);
    expect(server.version).toBe(version);
    expect(server.description.length).toBeLessThanOrEqual(100);
    expect(server.packages).toHaveLength(1);
    expect(server.packages[0]).toMatchObject({
      registryType: "npm",
      identifier: pkg.name,
      version,
      transport: { type: "stdio" },
    });
  });
  it("ship a README inside the plugin folder (required by the Claude directory)", () => {
    const readme = fs.readFileSync(new URL("../plugin/README.md", import.meta.url), "utf8");
    const words = readme.replace(/```[\s\S]*?```/g, "").split(/\s+/).filter(Boolean);
    expect(words.length).toBeGreaterThanOrEqual(40);
  });
  it("ship an empty denylist shape", () => {
    expect(read("denylist.json")).toEqual({ entries: expect.any(Array), apps: expect.any(Array) });
  });
  it("install no runtime dependencies: they are bundled, so the first npx start stays short", () => {
    const pkg = read("package.json");
    expect(pkg.dependencies ?? {}).toEqual({});
    expect(pkg.optionalDependencies ?? {}).toEqual({});
  });
});
