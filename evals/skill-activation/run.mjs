// Runs agent sessions for the skill-activation experiment. See README.md.
// node run.mjs --out DIR --mode probe|full --conditions mcp,skill --tasks positive,negative|a,b --reps 1 [--model M] [--skill desc] [--budget 3] [-j 5]
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { variantText } from "./variants.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const { values: o } = parseArgs({ options: {
  out: { type: "string" }, mode: { type: "string", default: "probe" },
  conditions: { type: "string", default: "none,mcp,skill,explicit" },
  tasks: { type: "string", default: "positive,negative" }, reps: { type: "string", default: "1" },
  model: { type: "string", default: "claude-sonnet-5-5" }, skill: { type: "string" }, label: { type: "string" },
  budget: { type: "string", default: "3" }, jobs: { type: "string", short: "j", default: "5" },
} });
if (!o.out) throw new Error("--out is required; use a directory outside any git repository");
if (o.conditions.includes("patched") && !o.skill) throw new Error("condition patched needs --skill, a name from variants.json");
const out = path.resolve(o.out);
const T = JSON.parse(fs.readFileSync(path.join(here, "tasks.json"), "utf8"));
const all = { ...T.positive, ...T.extra, ...T.negative };
const tasks = o.tasks.split(",").flatMap((t) => (T[t] ? Object.keys(T[t]) : [t]));

// Plugin variants differ only in the skill. `skill` and `explicit` use the text the pilot started from, so that a later change to plugin/ does not move the baseline. The local build stands in for npx, so start-up time is equal and offline.
function plugin(condition) {
  if (condition === "none") return null;
  const dir = path.join(out, "plugins", condition === "explicit" ? "skill" : condition + (condition === "patched" ? "-" + o.skill : ""));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(path.join(repo, "plugin"), dir, { recursive: true });
  fs.writeFileSync(path.join(dir, ".mcp.json"), JSON.stringify({ mcpServers: { "open-ui": {
    command: "node", args: [path.join(repo, "dist/cli.js")], env: { OPEN_UI_CACHE_DIR: path.join(out, "cache") } } } }));
  if (condition === "mcp") fs.rmSync(path.join(dir, "skills"), { recursive: true });
  else fs.writeFileSync(path.join(dir, "skills/open-ui/SKILL.md"), variantText(condition === "patched" ? o.skill : "original"));
  return dir;
}
const plugins = Object.fromEntries(o.conditions.split(",").map((c) => [c, plugin(c)]));

const TOOLS = "Read,Write,Edit,Glob,Grep,Skill,ToolSearch";
let spent = 0;

function session({ condition, task, rep }) {
  const id = [o.label ?? o.mode, condition, task, rep].join("__");
  const cwd = path.join(out, "work", id);
  fs.rmSync(cwd, { recursive: true, force: true });
  fs.cpSync(path.join(here, "fixture"), cwd, { recursive: true });
  fs.mkdirSync(path.join(out, "logs"), { recursive: true });
  const prompt = (condition === "explicit" ? "/open-ui:open-ui " : "") + all[task];
  const args = ["-p", "--model", o.model, "--setting-sources", "project,local", "--no-session-persistence",
    "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--include-hook-events",
    "--tools", TOOLS, "--permission-mode", "acceptEdits", "--allowedTools", TOOLS + ",mcp__plugin_open-ui_open-ui__*",
    "--max-budget-usd", o.mode === "probe" ? "0.5" : "2"];
  if (plugins[condition]) args.push("--plugin-dir", plugins[condition]);
  const started = Date.now();
  return new Promise((resolve) => {
    const env = { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: "false", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
      CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1" };
    for (const k of Object.keys(env)) if (/^CLAUDECODE$|^CLAUDE_CODE_(ENTRYPOINT|SESSION|SSE|CHILD)/.test(k)) delete env[k];
    const p = spawn("claude", args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    p.stdin.end(prompt);
    const log = fs.createWriteStream(path.join(out, "logs", id + ".jsonl"));
    log.write(JSON.stringify({ type: "run", id, condition, task, rep, mode: o.mode, label: o.label, model: o.model, prompt, cwd, skill: o.skill }) + "\n");
    let stop = null, buf = "", skill = false, mcp = false, err = "";
    const kill = (why) => {
      if (stop) return;
      stop = why;
      if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(p.pid), "/t", "/f"]);
      else p.kill("SIGTERM");
    };
    const timer = setTimeout(() => kill("timeout"), o.mode === "probe" ? 150_000 : 900_000);
    p.stderr.on("data", (d) => (err += d));
    p.stdout.on("data", (d) => {
      buf += d;
      for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) {
        const line = buf.slice(0, i);
        let m; try { m = JSON.parse(line); } catch { continue; }
        const ev = m.type === "stream_event" ? m.event : null;
        if (!ev || ["message_start", "message_delta", "content_block_start"].includes(ev.type)) log.write(JSON.stringify({ t: Date.now() - started, ...m }) + "\n");
        // A probe answers one question: what did the agent consult before it began to change files?
        if (o.mode === "probe") {
          if (ev?.type === "content_block_start" && ["Write", "Edit"].includes(ev.content_block?.name)) kill("first-edit");
          for (const c of m.type === "assistant" ? m.message.content : []) if (c.type === "tool_use") {
            if (c.name === "Skill" && /open-ui/.test(c.input.skill)) skill = true;
            if (c.name.startsWith("mcp__plugin_open-ui")) mcp = true;
          }
          if (skill && mcp) kill("both-seen");
        }
        if (m.type === "result") spent += m.total_cost_usd ?? 0;
      }
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      if (stop) spent += 0.06; // Killed runs report no cost; analyze.mjs estimates it from token counts.
      log.end(JSON.stringify({ type: "end", stop: stop ?? "finished", code, ms: Date.now() - started, stderr: err.slice(0, 500) }) + "\n", resolve);
      console.log(id, stop ?? "finished", code, Math.round((Date.now() - started) / 1000) + "s", "~$" + spent.toFixed(2));
    });
  });
}

const queue = [];
for (let rep = 1; rep <= +o.reps; rep++) for (const task of tasks) for (const condition of Object.keys(plugins)) queue.push({ condition, task, rep });
await Promise.all(Array.from({ length: +o.jobs }, async () => {
  while (queue.length) {
    if (spent >= +o.budget) return console.log("budget reached, not started:", queue.splice(0).length);
    await session(queue.shift());
  }
}));
