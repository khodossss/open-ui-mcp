// Writes package.json's version into the plugin manifests, the marketplace and the .mcp.json pin.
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
console.log(`synced ${version}`);
