// Reduces session logs to one row per session, without prompts, paths or model text.
// node analyze.mjs ROWS.json OUT... [--quality CHECKS.json]   (CHECKS.json: output of check-swipe-delete.mjs)
import fs from "node:fs";
import path from "node:path";
const args = process.argv.slice(2), q = args.indexOf("--quality");
const quality = q < 0 ? [] : JSON.parse(fs.readFileSync(args.splice(q, 2)[1], "utf8"));
const [target, ...outs] = args;
const T = JSON.parse(fs.readFileSync(new URL("./tasks.json", import.meta.url), "utf8"));
const MCP = "mcp__plugin_open-ui_open-ui__";
const rows = [];
for (const out of outs) for (const f of fs.readdirSync(path.join(out, "logs")).filter((f) => f.endsWith(".jsonl"))) {
  const file = path.join(out, "logs", f), L = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const run = L[0], end = L.at(-1), init = L.find((m) => m.subtype === "init"), result = L.find((m) => m.type === "result");
  const usage = L.find((m) => m.event?.type === "message_start")?.event.message.usage;
  const r = { id: run.id, batch: run.label ?? run.mode, mode: run.mode, model: init.model, cli: init.claude_code_version,
    condition: run.condition, skillText: { skill: "original", explicit: "original", patched: run.skill && path.basename(run.skill.replaceAll("\\", "/"), ".md") }[run.condition],
    task: run.task, kind: Object.keys(T).find((k) => T[k][run.task]),
    start: fs.statSync(file).mtimeMs - end.ms, // the log closes when the session ends; turned into seconds below
    // Separate facts. An MCP call is never evidence that the skill was loaded.
    listed: init.skills.includes("open-ui:open-ui"), skillByModel: false, skillByCommand: run.condition === "explicit" && init.slash_commands.includes("open-ui:open-ui"),
    toolSearches: 0, toolsFound: false, stillConnecting: 0, firstSearchMs: null, firstSearchTookMs: null, mcpCalls: 0,
    serverAtStart: init.mcp_servers.find((s) => /open-ui/.test(s.name))?.status, startTokens: usage && usage.input_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens,
    stop: end.stop, sec: Math.round(end.ms / 1000), costUsd: result?.total_cost_usd && +result.total_cost_usd.toFixed(4) };
  const pending = new Map();
  for (const m of L) {
    if (m.type === "assistant") for (const c of m.message.content) if (c.type === "tool_use") {
      pending.set(c.id, { name: c.name, t: m.t });
      if (c.name === "Skill" && /open-ui/.test(c.input.skill)) r.skillByModel = true;
      if (c.name === "ToolSearch") { r.toolSearches++; r.firstSearchMs ??= m.t - init.t; }
      if (c.name.startsWith(MCP)) r.mcpCalls++;
    }
    if (m.type === "user" && Array.isArray(m.message.content)) for (const c of m.message.content) {
      const call = pending.get(c.tool_use_id);
      if (c.type !== "tool_result" || call?.name !== "ToolSearch") continue;
      const text = JSON.stringify(c.content);
      r.firstSearchTookMs ??= m.t - call.t;
      if (/still connecting/i.test(text)) r.stillConnecting++;
      else if (text.includes(MCP)) r.toolsFound = true;
    }
  }
  const checks = quality.find((x) => x.dir === run.id);
  if (checks) { const { dir, errors, ...rest } = checks; r.checks = rest; }
  rows.push(r);
}
const first = Math.min(...rows.map((r) => r.start));
for (const r of rows) r.start = Math.round((r.start - first) / 1000);
rows.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
fs.writeFileSync(target, "[\n" + rows.map((r) => JSON.stringify(r)).join(",\n") + "\n]\n");
console.log(rows.length, "sessions written to", target);
