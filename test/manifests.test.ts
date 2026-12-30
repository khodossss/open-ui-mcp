import { createHash } from "node:crypto";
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
  it("carry guide.md as the body of the skill (run npm run sync-version) and ship it in the package", () => {
    const text = (p: string) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
    const skill = /^---\n[\s\S]*?\n---\n\n([\s\S]*)$/.exec(text("plugin/skills/open-ui/SKILL.md"))![1];
    expect(skill).toBe(text("guide.md"));
    expect(read("package.json").files).toContain("guide.md");
  });
  it("keep the skill's name and description: they decide when a client opens it (change them only with an activation test)", () => {
    const skill = fs.readFileSync(new URL("../plugin/skills/open-ui/SKILL.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    const front = /^---\n[\s\S]*?\n---\n/.exec(skill)![0];
    expect(createHash("sha256").update(front).digest("hex")).toBe("1a80ee5c1f13297374c8c89589bb15a47973ac18e4331fceb77252470b62f4c3");
  });
  it("say Unofficial wherever a catalog or a client shows a name or a description", () => {
    const server = read("server.json");
    const claude = read("plugin/.claude-plugin/plugin.json");
    const codex = read("plugin/.codex-plugin/plugin.json");
    const market = read(".claude-plugin/marketplace.json").plugins[0];
    for (const s of [server.title, claude.displayName, codex.interface.displayName, read(".agents/plugins/marketplace.json").interface.displayName])
      expect(s).toBe("Open UI MCP (unofficial)");
    for (const s of [server.description, claude.description, read("package.json").description]) expect(s).toMatch(/Unofficial/);
    expect(codex.description).toBe(claude.description);
    expect(market.description).toBe(claude.description);
  });
  it("point to an icon that exists", () => {
    const plugin = (p: string) => fs.existsSync(new URL(`../plugin/${p}`, import.meta.url));
    const codex = read("plugin/.codex-plugin/plugin.json").interface;
    for (const p of [read("plugin/.claude-plugin/plugin.json").icon, codex.composerIcon, codex.logo]) expect(plugin(p)).toBe(true);
    expect(read("server.json").icons[0].src).toMatch(/\/main\/plugin\/assets\/icon\.png$/);
  });
  it("ship a README inside the plugin folder (required by the Claude directory)", () => {
    const readme = fs.readFileSync(new URL("../plugin/README.md", import.meta.url), "utf8");
    const words = readme.replace(/```[\s\S]*?```/g, "").split(/\s+/).filter(Boolean);
    expect(words.length).toBeGreaterThanOrEqual(40);
  });
  it("ship an empty denylist shape", () => {
    const list = read("denylist.json");
    expect(list).toEqual({ entries: expect.any(Array), apps: expect.any(Array) });
    // An entry written in another way would silently remove nothing.
    for (const e of list.entries) expect(e).toMatch(/^(\d{10}|[a-z]+\/[\w-]+)$/);
    for (const a of list.apps) expect(a).toMatch(/\S/);
  });
  it("install no runtime dependencies: they are bundled, so the first npx start stays short", () => {
    const pkg = read("package.json");
    expect(pkg.dependencies ?? {}).toEqual({});
    expect(pkg.optionalDependencies ?? {}).toEqual({});
  });
});
