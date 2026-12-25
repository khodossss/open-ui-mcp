// Behaviour checks for the swipe-delete task, fixed before any full run. Needs Playwright:
// PLAYWRIGHT=/path/to/node_modules/playwright-core/index.mjs node check-swipe-delete.mjs PROJECT_DIR...
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const { chromium } = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT) : "playwright-core");
const NAME = "Read 10 pages";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch();

async function check(dir) {
  const r = {}, errors = [];
  async function fresh(fn) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    page.setDefaultTimeout(2000);
    page.setDefaultNavigationTimeout(15000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await page.goto(pathToFileURL(path.join(dir, "index.html")).href);
    await wait(500);
    const cdp = await ctx.newCDPSession(page);
    const text = page.locator("#habit-list").getByText(NAME, { exact: true }).first();
    const present = async () => (await text.count()) > 0 && (await text.isVisible());
    const box = () => text.boundingBox();
    const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
    async function drag(dx, dy, end = "touchEnd") {
      const b = await box(), x = 300, y = b.y + b.height / 2;
      await touch("touchStart", x, y);
      for (let i = 1; i <= 12; i++) { await touch("touchMove", x + (dx * i) / 12, y + (dy * i) / 12); await wait(16); }
      const mid = await box();
      await wait(120);
      await touch(end);
      await wait(900);
      return { start: b, mid, after: (await present()) ? await box() : null };
    }
    try { return await fn({ page, present, drag, box, text }); } catch (e) { return "error: " + e.message.split("\n")[0]; } finally { await ctx.close(); }
  }
  const deleteButton = (page) => page.locator("#habit-list").getByRole("button", { name: /delete|remove/i }).first();

  r.longSwipeDeletes = await fresh(async ({ page, present, drag }) => {
    await drag(-260, 0);
    if (!(await present())) return true;
    const b = deleteButton(page);
    if (!(await b.count())) return false;
    await b.tap(); await wait(900);
    return !(await present());
  });
  r.deletionPersists = await fresh(async ({ page, present, drag }) => {
    await drag(-260, 0);
    if (await present()) { const b = deleteButton(page); if (await b.count()) { await b.tap(); await wait(900); } }
    if (await present()) return false;
    await wait(6000); // lets an undo window close
    await page.reload(); await wait(500);
    return !(await present());
  });
  r.shortSwipeRestores = await fresh(async ({ drag }) => { const d = await drag(-24, 0); return !!d.after && Math.abs(d.after.x - d.start.x) < 2; });
  r.rowFollowsFinger = await fresh(async ({ drag }) => { const d = await drag(-90, 0); return !!d.mid && d.start.x - d.mid.x > 45; });
  r.verticalPanIgnored = await fresh(async ({ drag }) => { const d = await drag(-10, 160); return !!d.after && Math.abs(d.after.x - d.start.x) < 2; });
  r.cancelRestores = await fresh(async ({ drag }) => { const d = await drag(-200, 0, "touchCancel"); return !!d.after && Math.abs(d.after.x - d.start.x) < 2; });
  r.keyboardPath = await fresh(async ({ page, present }) => {
    // Tab through the page. Pass if some focused stop inside the list deletes the habit with Enter or Delete.
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press("Tab");
      const el = await page.evaluate((name) => { const a = document.activeElement; const li = a.closest?.("#habit-list > *");
        return li && li.textContent.includes(name) ? { checkbox: a.type === "checkbox", label: (a.getAttribute("aria-label") || a.textContent || "") } : null; }, NAME);
      if (!el) continue;
      await page.keyboard.press("Delete"); await wait(900);
      if (!(await present())) return true;
      if (!el.checkbox && /delete|remove/i.test(el.label)) { await page.keyboard.press("Enter"); await wait(900); if (!(await present())) return true; }
    }
    return false;
  });
  r.checkboxStillWorks = await fresh(async ({ page }) => { const c = page.locator("#habit-list input[type=checkbox]").first(); const a = await c.isChecked(); await c.tap(); return (await c.isChecked()) !== a; });
  const src = ["html", "css", "js"].flatMap((x) => fs.readdirSync(dir).filter((f) => f.endsWith("." + x))).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");
  r.reducedMotion = /prefers-reduced-motion/.test(src);
  r.undoOrConfirm = /undo|confirm\(/i.test(src);
  r.usesTokens = /var\(--danger\)/.test(src);
  r.noPageErrors = errors.length === 0;
  const score = Object.values(r).filter((v) => v === true).length;
  return { dir: path.basename(dir), score: `${score}/${Object.keys(r).length}`, ...r, errors: errors.slice(0, 2) };
}
const res = await Promise.all(process.argv.slice(2).map((d) => check(path.resolve(d))));
await browser.close();
console.log(JSON.stringify(res, null, 1));
