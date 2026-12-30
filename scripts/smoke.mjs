// Live check against the real upstream repository: `npm run build && npm run smoke`.
// Pass a path to check an installed package instead: `node scripts/smoke.mjs <folder>/node_modules/open-ui-mcp/dist/cli.js`.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const cache = fs.mkdtempSync(path.join(os.tmpdir(), "openui-smoke-"));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [process.argv[2] ?? fileURLToPath(new URL("../dist/cli.js", import.meta.url))],
  env: { ...process.env, OPEN_UI_CACHE_DIR: cache },
});
const client = new Client({ name: "smoke", version: "0" });
await client.connect(transport);

let failed = false;
async function step(name, args, check) {
  const t0 = Date.now();
  const r = await client.callTool({ name, arguments: args });
  const txt = r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
  const ok = !r.isError && check(r, txt);
  failed ||= !ok;
  console.log(`${ok ? "ok  " : "FAIL"} ${name} ${JSON.stringify(args)} · ${Date.now() - t0} ms · ${txt.length} chars`);
  if (!ok) console.log(txt.slice(0, 800));
  return { r, txt };
}

const s = await step("search", { query: "swipe carousel picker" }, (_r, t) => /\*\*\d{10}\*\* \(shots\/\d+\)/.test(t));
const first = /\*\*(\d{10})\*\*/.exec(s.txt)?.[1];
if (!first) {
  await client.close();
  fs.rmSync(cache, { recursive: true, force: true });
  console.log("search returned no entries, the other steps need one");
  process.exit(1);
}
await step("get_entry", { id: first }, (_r, t) => t.includes("## Behavior") && t.includes(`get_record("${first}")`));
await step("get_image", { id: first }, (r) => r.content.some((c) => c.type === "image"));
await step("get_record", { id: first }, (_r, t) => t.includes(`"reference_code": "${first}"`) && !t.includes('"Prompt"'));
await step("get_entry", { id: "shots/2202" }, (_r, t) => t.includes("Reference code: 1641945550"));
await step("get_entry", { id: "1641945550" }, (_r, t) => t.includes("Bevel Personality Picker"));
for (const section of ["motion", "appsites", "apps"]) {
  const r = await step("search", { section, limit: 1 }, (_r, t) => /\*\*\d{10}\*\*/.test(t));
  const code = /\*\*(\d{10})\*\*/.exec(r.txt)?.[1];
  if (code) await step("get_entry", { id: code }, (_r, t) => t.includes(`Reference code: ${code}`));
}
await step("get_app", { name: "bevel" }, (_r, t) => t.includes("# Bevel"));
await step("list_apps", { category: "Finance", limit: 5 }, (_r, t) => /of \d+ apps/.test(t) && t.includes("| Reference |"));
await step("list_tags", {}, (_r, t) => t.includes("# Interaction tags"));
await step("open_ui_guide", {}, (_r, t) => t.startsWith("# Using recorded app interactions as references"));

await client.close();
fs.rmSync(cache, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
