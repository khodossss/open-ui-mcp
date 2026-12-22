// Live check against the real upstream repository: `npm run build && npm run smoke`.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const cache = fs.mkdtempSync(path.join(os.tmpdir(), "openui-smoke-"));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL("../dist/cli.js", import.meta.url))],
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

const s = await step("search", { query: "swipe carousel picker" }, (_r, t) => /\*\*shots\/\d+\*\*/.test(t));
const first = /\*\*([a-z]+\/[\w-]+)\*\*/.exec(s.txt)[1];
await step("get_entry", { id: first }, (_r, t) => t.includes("## Behavior") || t.startsWith("[Open UI]"));
await step("get_image", { id: first }, (r) => r.content.some((c) => c.type === "image"));
await step("get_record", { id: first }, (_r, t) => t.includes('"section"'));
await step("search", { section: "snippets", tags: ["Tap"], limit: 3 }, (_r, t) => t.includes("snippets/"));
await step("get_snippet_code", { id: "snippets/169" }, (_r, t) => t.includes("import SwiftUI"));
await step("get_app", { name: "bevel" }, (_r, t) => t.includes("# Bevel"));
await step("list_apps", { category: "Finance", limit: 5 }, (_r, t) => /of \d+ apps/.test(t));
await step("list_tags", {}, (_r, t) => t.includes("# Interaction tags"));
await step("open_ui_guide", {}, (_r, t) => t.includes("# Open UI for agents"));
await step("get_image", { id: "snippets/169" }, (r) => r.content.some((c) => c.type === "image" && c.mimeType === "image/jpeg"));
await step("get_record", { id: "snippets/169" }, (_r, t) => t.length < 15000 && t.includes("get_snippet_code"));
await step("get_image", { id: "storyboards/067", index: 2 }, (r) => r.content.some((c) => c.type === "image"));

await client.close();
fs.rmSync(cache, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
