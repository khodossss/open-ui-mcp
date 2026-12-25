// Computes every number in docs/research/skill-activation.md from the published rows: node stats.mjs  (writes results/numbers.json)
import fs from "node:fs";
import { pathToFileURL } from "node:url";
export const all = JSON.parse(fs.readFileSync(new URL("./results/pilot-2026-12-25.json", import.meta.url), "utf8"));
// p1: the user's CLAUDE.md was loaded. smoke: another model.
const contaminated = all.filter((r) => r.batch === "p1"), smoke = all.filter((r) => r.batch === "smoke");
export const rows = all.filter((r) => !["p1", "smoke"].includes(r.batch));
export const probe = rows.filter((r) => r.mode === "probe"), full = rows.filter((r) => r.mode === "full");
// Matched batches: started in the same second, same tasks and repetitions, only the description differs.
export const matchedOld = probe.filter((r) => ["base", "base2"].includes(r.batch)), matchedNew = probe.filter((r) => ["desc", "desc2"].includes(r.batch));
export const otherNew = probe.filter((r) => ["both", "desc3", "body3", "body4"].includes(r.batch)); // later, or with a changed skill body
const allNew = [...matchedNew, ...otherNew], server = probe.filter((r) => r.condition === "mcp");
export const loaded = (r) => r.skillByModel, count = (a, p) => [a.filter(p).length, a.length];
const kind = (k) => (r) => r.kind === k, ui = (r) => r.kind !== "negative", frac = (a, p) => count(a, p).join("/");
export const TASKS = [...new Set(probe.map((r) => r.task))];

const lf = [0]; for (let i = 1; i < 300; i++) lf[i] = lf[i - 1] + Math.log(i);
const C = (n, k) => (k < 0 || k > n ? 0 : Math.exp(lf[n] - lf[k] - lf[n - k]));
function fisher([a, n], [b, m]) { // two-sided exact test
  const p = Array.from({ length: n + 1 }, (_, k) => (C(n, k) * C(m, a + b - k)) / C(n + m, a + b));
  return +p.filter((x) => x <= p[a] * (1 + 1e-9)).reduce((x, y) => x + y, 0).toPrecision(2);
}
const compare = (o, n) => Object.fromEntries(["positive", "extra", "negative"].map((k) => {
  const a = count(o.filter(kind(k)), loaded), b = count(n.filter(kind(k)), loaded);
  return [k, { old: a.join("/"), new: b.join("/"), fisher: fisher(a, b) }];
}));
const chain = (a) => ({ listed: frac(a, (r) => r.listed), loaded: frac(a, loaded), toolsFound: frac(a, (r) => loaded(r) && r.toolsFound), mcp: frac(a, (r) => loaded(r) && r.mcpCalls > 0) });
const afterLoad = (a) => count(a.filter((r) => ui(r) && loaded(r)), (r) => r.mcpCalls > 0);
const median = (a) => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, range = (a) => [Math.min(...a), Math.max(...a)];
const descOnly = allNew.filter((r) => r.skillText === "desc"), withInstruction = allNew.filter((r) => r.skillText.startsWith("desc-body"));
const searched = rows.filter((r) => r.toolSearches), waited = searched.filter((r) => r.stillConnecting), lost = [...matchedOld, ...allNew].filter((r) => loaded(r) && !r.mcpCalls);
const crowded = ["base2", "desc2", "mcponly", "full"]; // four runners started in the same second
const cUi = contaminated.filter((r) => r.condition === "skill" && ui(r)), oUi = matchedOld.filter(kind("positive"));

export const numbers = {
  sessions: { all: all.length, analysed: rows.length, probe: probe.length, full: full.length, contaminated: contaminated.length, otherModel: smoke.length, model: rows[0].model, cli: rows[0].cli },
  matched: { sizes: [matchedOld.length, matchedNew.length], startSec: Object.fromEntries(["base", "desc", "base2", "desc2"].map((b) => [b, Math.min(...rows.filter((r) => r.batch === b).map((r) => r.start))])), ...compare(matchedOld, matchedNew) },
  allSessions: { sizes: [matchedOld.length, allNew.length], ...compare(matchedOld, allNew) },
  perTask: Object.fromEntries(TASKS.map((t) => [t, [matchedOld, matchedNew, otherNew].map((d) => frac(d.filter((r) => r.task === t), loaded))])),
  falseActivationUpper95: +(1 - 0.05 ** (1 / allNew.filter((r) => !ui(r)).length)).toFixed(3), // one-sided, for zero events
  chainMatched: { old: chain(matchedOld.filter(ui)), new: chain(matchedNew.filter(ui)) }, chainAllNew: chain(allNew.filter(ui)),
  mcpOnceLoaded: { original: afterLoad(matchedOld).join("/"), descriptionOnly: afterLoad(descOnly).join("/"), withInstruction: afterLoad(withInstruction).join("/"), fisher: fisher(afterLoad(descOnly), afterLoad(withInstruction)) },
  loadedButNoMcp: { sessions: lost.length, neverSearched: lost.filter((r) => !r.toolSearches).length, stillConnecting: lost.filter((r) => r.stillConnecting).length },
  connectionDelay: {
    pendingAtStart: frac(rows.filter((r) => r.serverAtStart), (r) => r.serverAtStart === "pending"),
    searchedAndTold: { fourBatchesAtOnce: frac(searched.filter((r) => crowded.includes(r.batch)), (r) => r.stillConnecting), otherBatches: frac(searched.filter((r) => !crowded.includes(r.batch)), (r) => r.stillConnecting) },
    waitBeforeAnswerMs: range(waited.map((r) => r.firstSearchTookMs)), neverUsedMcpAfterwards: frac(waited, (r) => !r.mcpCalls),
    medianMsToFirstSearch: { serverOnly: median(server.filter((r) => r.toolSearches).map((r) => r.firstSearchMs)), skillLoadedFirst: median(probe.filter((r) => loaded(r) && r.toolSearches).map((r) => r.firstSearchMs)) },
  },
  serverOnly: { mcp: frac(server, (r) => r.mcpCalls), searched: frac(server, (r) => r.toolSearches), told: frac(server, (r) => r.stillConnecting), toldAndNoMcp: server.filter((r) => r.stillConnecting && !r.mcpCalls).length },
  contaminatedAdded: { alone: frac(cUi, loaded), withMatchedOld: frac([...cUi, ...oUi], loaded), startTokens: { contaminated: median(contaminated.filter((r) => r.condition === "skill").map((r) => r.startTokens)), clean: median(matchedOld.map((r) => r.startTokens)) } },
  full: Object.fromEntries(["none", "mcp", "skill", "patched", "explicit"].map((c) => { const g = full.filter((r) => r.condition === c);
    return [c, { loaded: frac(g, (r) => r.skillByModel || r.skillByCommand), mcp: frac(g, (r) => r.mcpCalls), checks: g.map((r) => r.checks.score), costUsd: +mean(g.map((r) => r.costUsd)).toFixed(3) }]; })),
};
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = JSON.stringify(numbers, null, 2) + "\n";
  fs.writeFileSync(new URL("./results/numbers.json", import.meta.url), text);
  console.log(text);
}
