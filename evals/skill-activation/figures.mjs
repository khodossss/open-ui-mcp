// Draws docs/research/media/skill-activation-*.svg from the published rows: node figures.mjs
import fs from "node:fs";
import { matchedOld, matchedNew, otherNew, count, loaded, numbers as n } from "./stats.mjs";
const T = JSON.parse(fs.readFileSync(new URL("./tasks.json", import.meta.url), "utf8"));
const OLD = "#eb6834", NEW = "#2a78d6", INK = "#191919", MUTED = "#5c5c5c", LINE = "#dcdcdc", W = 1200;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const t = (x, y, s, { size = 18, fill = INK, w = 400, a = "start" } = {}) => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${w}" text-anchor="${a}">${esc(s)}</text>\n`;
const line = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${LINE}"/>\n`;
const box = (x, y, w, h, fill, rx = 4) => `<rect x="${x}" y="${y}" width="${+w.toFixed(1)}" height="${h}" rx="${rx}" fill="${fill}"/>\n`;
const key = (x, y, c, s) => box(x, y - 13, 16, 16, c) + t(x + 24, y, s, { size: 17 });
const save = (name, h, label, body) => {
  fs.writeFileSync(new URL(`../../docs/research/media/skill-activation-${name}.svg`, import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${h}" width="${W}" height="${h}" font-family="'Segoe UI', Helvetica, Arial, sans-serif" role="img" aria-label="${esc(label)}">\n${box(0, 0, W, h, "#ffffff", 0)}${body}</svg>\n`);
  console.log(name, `${W}x${h}`);
};
const SETS = [["positive", "Five UI tasks", "the skill should load"], ["extra", "Three extra UI tasks", "the skill should load"], ["negative", "Five other tasks", "the skill should not load"]];

{ // Matched batches only
  const x0 = 350, x1 = 1010, X = (p) => x0 + p * (x1 - x0);
  let b = t(40, 52, "How often the agent loaded the skill on its own", { size: 28, w: 600 }) + t(40, 82, `Matched batches: started together, same tasks and repetitions, ${n.matched.sizes.join(" vs ")} sessions.`, { fill: MUTED });
  b += key(40, 122, OLD, "Old description") + key(220, 122, NEW, "New description");
  for (const p of [0, 0.25, 0.5, 0.75, 1]) b += line(X(p), 150, X(p), 510) + t(X(p), 534, p * 100 + "%", { size: 15, fill: MUTED, a: "middle" });
  SETS.forEach(([k, name, sub], i) => {
    const y = 168 + i * 118;
    b += t(40, y + 34, name, { w: 600, size: 20 }) + t(40, y + 59, sub, { size: 16, fill: MUTED });
    [[matchedOld, OLD], [matchedNew, NEW]].forEach(([d, c], j) => {
      const [a, m] = count(d.filter((r) => r.kind === k), loaded), yy = y + j * 42;
      if (a) b += box(X(0), yy, X(a / m) - X(0), 36, c);
      b += t(X(a / m) + 12, yy + 25, `${a} of ${m}`, { w: 600, size: 19 });
    });
  });
  b += t(40, 582, `${n.sessions.model}, one small project. Sessions repeat the same few prompts, so they are not independent observations.`, { size: 16, fill: MUTED });
  b += t(40, 610, "This shows activation only, not MCP use and not the quality of the result.", { size: 16, fill: MUTED });
  save("matched", 636, "Skill activation in matched batches, old and new description", b);
}
{ // Every probe session, by task
  const cols = [[matchedOld, 570, OLD, "Old", "matched"], [matchedNew, 740, NEW, "New", "matched"], [otherNew, 910, NEW, "New", "other sessions"]];
  let y = 172, b = t(40, 52, "One dot per session, by task", { size: 28, w: 600 }) + t(40, 82, "Filled: the agent loaded the skill. Hollow: it did not.", { fill: MUTED });
  for (const [, x, , a, c] of cols) b += t(x, 118, a, { w: 600, size: 17 }) + t(x, 140, c, { size: 15, fill: MUTED });
  for (const [k, name] of SETS) {
    b += line(40, y - 12, W - 40, y - 12) + t(40, y + 16, name, { w: 600, size: 17 }); y += 46;
    for (const [task, prompt] of Object.entries(T[k])) {
      b += t(40, y + 6, prompt, { size: 17 });
      for (const [d, x, c] of cols) {
        const [a, m] = count(d.filter((r) => r.task === task), loaded);
        for (let i = 0; i < m; i++) b += `<circle cx="${x + 8 + i * 22}" cy="${y}" r="7" fill="${i < a ? c : "#ffffff"}" stroke="${c}" stroke-width="2"/>\n`;
        b += t(x + 10 + m * 22, y + 6, `${a}/${m}`, { size: 16, fill: MUTED });
      }
      y += 32;
    }
    y += 14;
  }
  b += t(40, y + 14, "Other sessions ran later or with a changed skill body. The old description has no counterpart to them.", { size: 16, fill: MUTED });
  save("by-task", y + 38, "Skill activation per task, one dot per session", b);
}
{ // Discovery, activation, MCP use
  const o = n.chainMatched.old, w = n.chainMatched.new, L = { cc: 130, m: 420, s: 710 }, cx = [905, 1070];
  const steps = [
    ["cc", "m", "1. Skill name and description are listed", "discovery", o.listed, w.listed],
    ["m", "cc", "2. Skill(open-ui)", "activation: returns the body of SKILL.md", o.loaded, w.loaded],
    ["m", "cc", "3. ToolSearch", "waits about 5 s if the server is connecting", o.toolsFound, w.toolsFound],
    ["m", "s", "4. First call to an open-ui tool", "MCP use", o.mcp, w.mcp],
  ];
  const top = 200, gap = 88, y1 = top + steps.length * gap, end = y1 + 66;
  let b = `<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5L0 10z" fill="${INK}"/></marker></defs>\n`;
  b += t(40, 52, "From a listed skill to a used MCP server", { size: 28, w: 600 }) + t(40, 82, "Sessions that completed each step. Eight UI tasks, matched batches.", { fill: MUTED });
  for (const [k, name] of [["cc", "Claude Code"], ["m", "Model"], ["s", "MCP server"]]) b += `<line x1="${L[k]}" y1="154" x2="${L[k]}" y2="${end}" stroke="#b5b5b5" stroke-width="1.5" stroke-dasharray="5 5"/>\n` + box(L[k] - 80, 114, 160, 40, "#f0f0f0", 6) + t(L[k], 140, name, { w: 600, a: "middle" });
  b += key(cx[0] - 30, 140, OLD, "Old") + key(cx[1] - 30, 140, NEW, "New");
  steps.forEach(([from, to, title, sub, a, c], i) => {
    const y = top + i * gap, mid = (L[from] + L[to]) / 2, d = L[to] > L[from] ? 1 : -1;
    b += t(mid, y, title, { w: 600, size: 15, a: "middle" }) + `<line x1="${L[from] + 4 * d}" y1="${y + 14}" x2="${L[to] - 4 * d}" y2="${y + 14}" stroke="${INK}" stroke-width="2" marker-end="url(#a)"/>\n` + t(mid, y + 36, sub, { size: 14, fill: MUTED, a: "middle" });
    [a, c].forEach((v, j) => (b += t(cx[j], y + 20, v.replace("/", " of "), { w: 600, size: 20, a: "middle" })));
    b += line(850, y + 52, W - 40, y + 52);
  });
  b += box(L.cc - 80, y1 - 6, L.s - L.cc + 160, 52, "#f0f0f0", 6) + t(L.m, y1 + 26, "5. Edits and the quality of the result", { w: 600, size: 16, a: "middle" }) + t((cx[0] + cx[1]) / 2, y1 + 26, "not measured in these sessions", { size: 16, fill: MUTED, a: "middle" });
  b += t(40, end + 34, "Sessions were stopped at the first edit, or once both the skill and the server had been used.", { size: 15, fill: MUTED });
  save("sequence", end + 58, "Sequence from skill discovery to MCP use with session counts", b);
}
