// Writes package.json's version into package-lock.json, the plugin manifests, the marketplace, the .mcp.json pin and server.json,
// and guide.md into the body of the skill.
import fs from "node:fs";

const root = new URL("../", import.meta.url);
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, root), "utf8"));
const write = (p, v) => fs.writeFileSync(new URL(p, root), JSON.stringify(v, null, 2) + "\n");
const { version } = read("package.json");

for (const p of ["plugin/.claude-plugin/plugin.json", "plugin/.codex-plugin/plugin.json"]) write(p, { ...read(p), version });
const m = read(".claude-plugin/marketplace.json");
m.plugins = m.plugins.map((x) => (x.name === "open-ui" ? { ...x, version } : x));
write(".claude-plugin/marketplace.json", m);
const mcp = read("plugin/.mcp.json");
mcp.mcpServers["open-ui"].args = ["-y", `open-ui-mcp@${version}`];
write("plugin/.mcp.json", mcp);
const lock = read("package-lock.json");
lock.version = version;
lock.packages[""].version = version;
write("package-lock.json", lock);
const server = read("server.json");
server.version = version;
server.packages = server.packages.map((x) => (x.identifier === "open-ui-mcp" ? { ...x, version } : x));
write("server.json", server);
const skill = new URL("plugin/skills/open-ui/SKILL.md", root);
const [frontmatter] = /^---\n[\s\S]*?\n---\n/.exec(fs.readFileSync(skill, "utf8"));
fs.writeFileSync(skill, `${frontmatter}\n${fs.readFileSync(new URL("guide.md", root), "utf8")}`);
console.log(`synced ${version}`);
