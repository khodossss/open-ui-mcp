// Token totals and an estimated list price for all sessions, including stopped ones: node cost.mjs OUT...
// Rates per million tokens are fitted to the CLI's own total_cost_usd; the check line shows the fit error on finished sessions.
import fs from "node:fs";
import path from "node:path";
const RATE = { input: 2, output: 10, read: 0.2, write: 4 }; // claude-sonnet-5-5, 1 h cache writes
let est = 0, n = 0, estDone = 0, realDone = 0; const by = {};
for (const out of process.argv.slice(2)) for (const f of fs.readdirSync(path.join(out, "logs"))) {
  const L = fs.readFileSync(path.join(out, "logs", f), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  let c = 0;
  for (const m of L) if (m.type === "stream_event") {
    const u = m.event.type === "message_start" ? m.event.message.usage : m.event.type === "message_delta" ? m.event.usage : null;
    if (!u) continue;
    if (m.event.type === "message_start") c += u.input_tokens * RATE.input + u.cache_read_input_tokens * RATE.read + u.cache_creation_input_tokens * RATE.write;
    else c += u.output_tokens * RATE.output;
  }
  c /= 1e6;
  const res = L.find((m) => m.type === "result");
  if (res?.total_cost_usd) { estDone += c; realDone += res.total_cost_usd; }
  const k = `${L[0].model} ${L[0].mode}`;
  (by[k] ??= []).push(res?.total_cost_usd ?? c); est += res?.total_cost_usd ?? c; n++;
}
for (const [k, v] of Object.entries(by)) console.log(k, v.length, "sessions, mean $", (v.reduce((a, b) => a + b) / v.length).toFixed(3));
console.log(`fit check on finished sessions: estimated $${estDone.toFixed(3)}, reported $${realDone.toFixed(3)}`);
console.log(`total: ${n} sessions, about $${est.toFixed(2)}`);
