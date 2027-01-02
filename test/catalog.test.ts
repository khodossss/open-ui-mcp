import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CatalogStore, buildCatalog, cleanRecord, resolveKey, sectionsOf, suggest, withoutRemoved } from "../src/catalog.js";
import { excerpt, search } from "../src/search.js";
import { Source, SourceError } from "../src/source.js";
import type { Config } from "../src/config.js";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "repo");
const read = (p: string) => JSON.parse(fs.readFileSync(path.join(REPO, p), "utf8"));
const guides = read("guides/index.json");
const SECTIONS = sectionsOf(guides);
const indexes = Object.fromEntries(SECTIONS.map((s) => [s, read(`library/index/${s}.json`)]));
const deny = { entries: ["shots/0099"], apps: [] };
const cat = buildCatalog(indexes, guides, deny);

describe("sectionsOf", () => {
  it("takes the sections upstream indexes, known ones first", () => {
    expect(SECTIONS).toEqual(["shots", "motion", "appsites", "apps"]);
    expect(sectionsOf({ ...guides, legacy_entries: { "zines/1": "x", "shots/1": "y" } })).toEqual(["shots", "zines"]);
    expect(sectionsOf({ apps: {}, entries: {}, images: {} })).toEqual(["shots", "motion", "appsites", "apps"]);
  });
});

describe("buildCatalog", () => {
  it("keys entries by reference code, minus the denylist", () => {
    expect(cat.entries.map((e) => e.key).sort()).toEqual(["1000000016", "1641945550", "2000000199", "3000000100", "4000000001"]);
  });
  it("matches the denylist by reference code too", () => {
    const c = buildCatalog(indexes, guides, { entries: ["1641945550"], apps: [] });
    expect(c.byKey.has("1641945550")).toBe(false);
    expect(c.byKey.has("1000000099")).toBe(true);
  });
  it("reduces records to upstream fields with repo media paths", () => {
    const e = cat.byKey.get("1641945550")!;
    expect(e).toMatchObject({
      legacy: "shots/2202",
      section: "shots",
      id: "2202",
      title: "Acme Persona Carousel",
      app: "Acme Health",
      category: "Health & Fitness",
      description: "Horizontal swiping carousel to pick a companion.",
      guide: "guides/references/1641945550/DESIGN.md",
    });
    expect(e.tags).toContain("Carousel");
    expect(e.media).toEqual([
      "library/by-app/Acme Health/shots/2202-acme-persona-carousel/image-0.png",
      "library/by-app/Acme Health/shots/2202-acme-persona-carousel/video.mp4",
    ]);
  });
  it("uses motion_tags and falls back to Meta Description, then Intro", () => {
    expect(cat.byKey.get("2000000199")!.tags).toEqual(["3D", "Logo", "Brand Identity"]);
    expect(cat.byKey.get("3000000100")!.description).toBe("A drag gesture wipes snow to reveal content.");
    expect(cat.byKey.get("4000000001")!.description).toBe("Acme Health interactions.");
  });
  it("falls back to section/ID keys for records without a reference code", () => {
    const old = buildCatalog(
      { shots: [{ id: "0016", title: "Old", app: "A", fields: {}, media: [] }] },
      { apps: {}, entries: { "shots/0016": "guides/shots/0016/DESIGN.md" }, images: {} },
      { entries: [], apps: [] },
    );
    expect(old.byKey.get("shots/0016")!.guide).toBe("guides/shots/0016/DESIGN.md");
  });
  it("drops denylisted apps", () => {
    const c = buildCatalog(indexes, guides, { entries: [], apps: ["glow studio"] });
    expect(c.entries.some((e) => e.app === "Glow Studio")).toBe(false);
  });
});

describe("cleanRecord", () => {
  it("strips player HTML and the upstream prompt without touching the cached original", () => {
    const rec = read("library/index/shots.json")[0];
    const r = cleanRecord(rec);
    expect(r.fields["player.style"]).toBeUndefined();
    expect(r.fields.Prompt).toBeUndefined();
    expect(rec.fields["player.style"]).toBeDefined();
    expect(rec.fields.Prompt).toBe("Build a carousel.");
  });
  it("strips the link to the author's profile and the addresses of the video host, and keeps the author's name and the file paths", () => {
    const rec = {
      id: "1",
      fields: { Title: "T", Handle: "Ann", "Handle link": "https://ann.example", "Poster URL": "https://cdn.example/p", "Video URL": "https://cdn.example/v" },
      media: [{ url: "https://cdn.example/v.mp4", source_url: "https://cdn.example/p.png", file: "a/video.mp4", bytes: 5 }, null],
    };
    expect(cleanRecord(rec)).toEqual({ id: "1", fields: { Title: "T", Handle: "Ann" }, media: [{ file: "a/video.mp4", bytes: 5 }, null] });
    expect(rec.media[0]).toHaveProperty("url");
  });
  it("strips links to the profiles of people and addresses of logos, and keeps what says whose work it is", () => {
    const kept = {
      "App Name": "Acme", "App Store Link": "https://store.example/acme", "Apple Design Awards Link": "https://awards.example",
      Studio: "Glow", "Studio Link": "glow.example", "Case study": "glow.example/acme", "Product Link": "acme.example", "Website link": "acme.example",
      Handle: "Ann", "Member 1": "Bo", "Member 10": "Cy",
    };
    const people = Object.fromEntries([1, 2, 10].map((n) => [`Member ${n} Link`, "https://www.linkedin.com/in/someone/"]));
    const logos = { "App Logo": "{}", "Studio Icon": "{}", "Product Icon": "{}", Favicon: "{}" };
    expect(cleanRecord({ fields: { ...kept, ...people, ...logos } }).fields).toEqual(kept);
  });
});

describe("search", () => {
  it("ranks title hits first and counts all matches", () => {
    const r = search(cat, { query: "carousel" });
    expect(r.results[0].key).toBe("1641945550");
    expect(r.total).toBe(2);
  });
  it("requires every tag in the filter, case-insensitively", () => {
    expect(search(cat, { tags: ["swipe", "TAP"] }).results.map((e) => e.key)).toEqual(["1641945550"]);
  });
  it("filters by section, app and category", () => {
    expect(search(cat, { section: "Motion" }).results.map((e) => e.key)).toEqual(["2000000199"]);
    expect(search(cat, { app: "glow studio" }).total).toBe(2);
    expect(search(cat, { category: "entertainment" }).results.map((e) => e.key)).toEqual(["3000000100"]);
  });
  const made = (rows: { id: string; title: string; app?: string; tags?: string[]; desc?: string; long?: string }[]) =>
    buildCatalog(
      { shots: rows.map((r) => ({ id: r.id, title: r.title, app: r.app ?? "X", Interaction: r.tags ?? [], fields: { "Short Description": r.desc ?? "", "Long Description": r.long ?? "" }, media: [] })) },
      { apps: {}, entries: {}, images: {} },
      { entries: [], apps: [] },
    );
  const ids = (c: ReturnType<typeof made>, query: string) => search(c, { query }).results.map((e) => e.id);

  it("ranks a whole word above the start of a longer word, and that above the middle of one", () => {
    const c = made([{ id: "1", title: "Retape" }, { id: "2", title: "Tapestry Header" }, { id: "3", title: "Double Tap Heart" }]);
    expect(ids(c, "tap")).toEqual(["3", "2", "1"]);
  });
  it("treats a plural as the same word", () => {
    const c = made([{ id: "1", title: "Tabletop" }, { id: "2", title: "Tabs" }]);
    expect(ids(c, "tab")).toEqual(["2", "1"]);
    expect(ids(made([{ id: "1", title: "Slider" }]), "sliders")).toEqual(["1"]);
  });
  it("ranks an entry with every word above one that repeats a single word", () => {
    const c = made([
      { id: "1", title: "Swipe Tooltip", app: "Swipe", tags: ["Swipe"], desc: "Swipe." },
      { id: "2", title: "Row", desc: "Swipe a row to delete it." },
    ]);
    expect(ids(c, "swipe delete")).toEqual(["2", "1"]);
    expect(search(c, { query: "swipe delete" })).toMatchObject({ total: 2, full: 1 });
  });
  it("ignores filler words, unless the query has nothing else", () => {
    const c = made([{ id: "1", title: "Tooltip" }, { id: "2", title: "Swipe to Delete" }]);
    expect(ids(c, "swipe to delete")).toEqual(["2"]);
    expect(ids(c, "to")).toEqual(["2", "1"]);
  });
  it("finds an app whose name is a filler word", () => {
    const c = made([{ id: "1", title: "Pace Ring", app: "On" }, { id: "2", title: "Lap Timer", app: "Run Club" }, { id: "3", title: "Card", app: "Z" }]);
    expect(ids(c, "On running")).toEqual(["1", "2"]);
    expect(ids(c, "pace ring on")).toEqual(["1"]);
    expect(ids(c, "on")).toEqual(["1"]);
  });
  it("puts an app named in full first, filler words included", () => {
    const c = made([
      { id: "1", title: "Find Friends Map" },
      { id: "2", title: "Map Pin", app: "Find My" },
      { id: "3", title: "Find Map Search", app: "My Map Find" },
    ]);
    expect(ids(c, "find my map")[0]).toBe("2");
  });
  it("does not take a filler word in the middle of a query for an app", () => {
    const c = made([{ id: "1", title: "Swipe Row", app: "On" }, { id: "2", title: "Swipe the Card" }, { id: "3", title: "Pace Ring", app: "On" }]);
    expect(ids(c, "swipe on card")).toEqual(["2", "1", "3"]);
    expect(search(c, { query: "swipe on card" }).full).toBe(1);
    const d = made([{ id: "1", title: "Swipe", app: "On", tags: ["Swipe"], desc: "Swipe." }, { id: "2", title: "Row", desc: "Swipe a card." }]);
    expect(ids(d, "swipe on card")).toEqual(["2", "1"]);
  });
  it("counts two words that an entry writes as one", () => {
    const c = made([{ id: "1", title: "Drop Shadow" }, { id: "2", title: "Dropdown Menu" }, { id: "3", title: "Pull Down" }]);
    expect(search(c, { query: "drop down" })).toMatchObject({ total: 3, full: 1 });
    expect(ids(c, "drop down")[0]).toBe("2");
    expect(search(made([{ id: "1", title: "Tooltips" }]), { query: "tool tip" }).full).toBe(1);
    expect(search(c, { query: "down drop" }).full).toBe(0);
    expect(ids(c, "drop downs")[0]).toBe("2");
  });
  it("weighs a title above a tag or an app name, and those above the description", () => {
    const c = made([
      { id: "1", title: "A", desc: "Has a wheel." },
      { id: "2", title: "B", tags: ["Wheel"] },
      { id: "3", title: "Wheel" },
      { id: "4", title: "C", app: "Wheel" },
    ]);
    expect(ids(c, "wheel")).toEqual(["3", "2", "4", "1"]);
    const d = made([{ id: "1", title: "A", desc: "Has a wheel." }, { id: "2", title: "C", app: "Wheel" }]);
    expect(ids(d, "wheel")).toEqual(["2", "1"]);
  });
  it("looks at the first 24 different words, so that a pasted text does not block the server", () => {
    const c = made([{ id: "1", title: "Slider" }, { id: "2", title: "Carousel" }]);
    const noise = Array.from({ length: 23 }, (_, i) => `zz${i}`).join(" ");
    expect(ids(c, `slider ${noise} carousel`)).toEqual(["1"]);
    expect(ids(c, `slider ${"zz0 the ".repeat(50)} carousel`)).toEqual(["1", "2"]);
  });
  it("finds words that only the long description has, below the same words in the title", () => {
    const c = made([
      { id: "1", title: "Row", long: "<p>A <b>haptic</b> tick confirms the drop.&nbsp;Then it settles.</p>" },
      { id: "2", title: "Haptic Dial" },
    ]);
    expect(ids(c, "haptic")).toEqual(["2", "1"]);
    expect(c.entries[0].long).toBe("A haptic tick confirms the drop. Then it settles.");
  });
  it("treats the forms of a word as one word, and leaves short words and -eed, -ss alone", () => {
    const c = made([{ id: "1", title: "Swiping Cards" }]);
    for (const q of ["swipe", "swiped", "swipes", "card"]) expect(search(c, { query: q }).full, q).toBe(1);
    expect(search(made([{ id: "1", title: "Spring" }]), { query: "spr" }).full).toBe(1);
    expect(ids(made([{ id: "1", title: "Speed" }, { id: "2", title: "Press" }, { id: "3", title: "Red" }]), "spending pres re").length).toBe(2);
  });
  it("keeps words apart that only look like forms of each other", () => {
    const pairs = "file fill, tape tap, plane plan, note not, role roll, pane pan, state stats, settings set, care car, paste past, evening even, news new, canvas canva, ad adding, rate rating, list listing, head heading, land landing, build building, set setting, book booking, train training, fast fasting, glass glasses, date dating, save savings, hold holdings, stand standings, market marketing, board boarding, income incoming, good goods, short shorts, live living, wind winding, bear bearing";
    for (const [one, other] of pairs.split(", ").map((p) => p.split(" "))) {
      const c = made([{ id: "1", title: one }, { id: "2", title: other }]);
      expect(ids(c, one)[0], one).toBe("1");
      expect(ids(c, other)[0], other).toBe("2");
      expect([search(c, { query: `${one} ${other}` }).full, one, other]).toEqual([one.startsWith(other) || other.startsWith(one) ? 1 : 0, one, other]);
    }
  });
  it("knows the forms of words that double a letter, drop an e or end in y", () => {
    const forms = ["swipe swipes swiped swiping", "tap taps tapped tapping", "tape tapes taped taping", "fill fills filled filling", "scroll scrolls scrolled scrolling", "switch switches switched switching", "story stories", "copy copies copied copying", "toggle toggles toggled toggling", "record records recorded recording", "add adds added adding", "box boxes boxed boxing", "emoji emojis", "menu menus", "echo echoes echoed echoing", "setting settings", "lens lenses", "bus buses"];
    for (const f of forms.map((x) => x.split(" ")))
      for (const title of f) for (const q of f) expect(search(made([{ id: "1", title: `${title} card` }, { id: "2", title: f[0] }]), { query: q }).full, `${q} in ${title}`).toBe(2);
    for (const q of ["swipe", "swiped", "swipes"]) expect(search(made([{ id: "1", title: "Swiping" }]), { query: q }).full, q).toBe(1);
    expect(search(made([{ id: "1", title: "Tapped" }]), { query: "taps" }).full).toBe(1);
    expect(search(made([{ id: "1", title: "Skilled" }]), { query: "skills" }).full).toBe(1);
    expect(search(made([{ id: "1", title: "Hop" }]), { query: "hoping" })).toMatchObject({ total: 0, missing: ["hoping"] });
  });
  it("ranks a rare word above a common one when entries have as many words", () => {
    const common = Array.from({ length: 8 }, (_, i) => ({ id: `${i + 10}`, title: "Card" }));
    expect(ids(made([...common, { id: "99", title: "Undo" }]), "card undo")[0]).toBe("99");
  });
  it("puts entries of a named app before others with as many words, but not before those with more", () => {
    const c = made([
      { id: "1", title: "Streak Lingo Bar", tags: ["Streak"], desc: "Lingo streak." },
      { id: "2", title: "Flame", app: "Lingo", long: "A streak counter." },
      { id: "3", title: "Home", app: "Lingo" },
    ]);
    expect(ids(c, "lingo streak")).toEqual(["2", "1", "3"]);
  });
  it("puts the entry whose title is the query first", () => {
    const c = made([{ id: "1", title: "Card Swipe Card Swipe", tags: ["Card", "Swipe"], desc: "Card swipe." }, { id: "2", title: "Card Swipe" }]);
    expect(ids(c, "card swipe")[0]).toBe("2");
  });
  it("names the words that no entry has, whatever the filters", () => {
    const c = made([{ id: "1", title: "Toast" }]);
    expect(search(c, { query: "undo toast" }).missing).toEqual(["undo"]);
    expect(search(c, { query: "toast", app: "Other" })).toMatchObject({ total: 0, missing: [] });
    expect(search(c, {}).missing).toEqual([]);
  });
  it("names a word that entries have only inside another word", () => {
    expect(search(made([{ id: "1", title: "Retape" }]), { query: "tap" })).toMatchObject({ total: 1, full: 0, missing: ["tap"] });
  });
  it("prefers the entry that says it in fewer words, and lets repeating a word stop helping", () => {
    const filler = "Then it slowly settles back in place under the finger. ".repeat(4);
    expect(ids(made([{ id: "1", title: "A", long: `A haptic tick. ${filler}` }, { id: "2", title: "B", long: "A haptic tick." }]), "haptic")).toEqual(["2", "1"]);
    const rest = Array.from({ length: 9 }, (_, i) => ({ id: `${i + 10}`, title: "C", long: "x ".repeat(9) }));
    const c = made([{ id: "1", title: "A", long: `${"undo ".repeat(4)} toast x x x x` }, { id: "2", title: "B", long: "undo undo toast toast x x x x x" }, ...rest]);
    expect(ids(c, "undo toast")).toEqual(["2", "1"]);
  });
  it("looks for app names in the first 200 words only", () => {
    const c = made([{ id: "1", title: "Slider", app: "Run Club" }, { id: "2", title: "Run Club Slider", app: "A" }]);
    expect(ids(c, `${"slider ".repeat(190)}run club`)).toEqual(["1", "2"]);
    expect(ids(c, `${"slider ".repeat(210)}run club`)).toEqual(["2", "1"]);
  });
  it("is not confused by words that objects have by themselves", () => {
    expect(search(cat, { query: "constructor toString __proto__" }).total).toBe(0);
  });
  it("quotes the long description only when nothing shown has the word", () => {
    const [e] = made([{ id: "1", title: "Row", desc: "Swipe a row.", long: "Swipe it. A haptic tick confirms. It settles." }]).entries;
    expect(excerpt(e, "haptic row")).toBe("A haptic tick confirms.");
    expect(excerpt(e, "swiping row")).toBe("");
    expect(excerpt(e, "confirmed row")).toBe("A haptic tick confirms.");
    expect(excerpt({ ...e, long: `Haptic ${"word ".repeat(100)}` }, "haptic").length).toBeLessThanOrEqual(200);
  });
  it("caps the limit and returns nothing for no match", () => {
    expect(search(cat, { query: "zzzz" }).total).toBe(0);
    expect(search(cat, { limit: 1 }).results).toHaveLength(1);
  });
});

describe("resolveKey / suggest", () => {
  it("accepts reference codes and legacy section/ID with any separator or missing leading zeros", () => {
    expect(resolveKey(cat, " 1641945550 ")).toBe("1641945550");
    expect(resolveKey(cat, "shots/2202")).toBe("1641945550");
    expect(resolveKey(cat, "Shots 16")).toBe("1000000016");
    expect(resolveKey(cat, "apps/x_acme")).toBe("4000000001");
    expect(resolveKey(cat, "shots/9999")).toBeNull();
    expect(resolveKey(cat, "9999999999")).toBeNull();
    expect(resolveKey(cat, "nonsense")).toBeNull();
  });
  it("suggests nearby keys", () => {
    expect(suggest(cat, "carousel")).toContain("1641945550");
    expect(suggest(cat, "16419455")).toEqual(["1641945550"]);
  });
});

describe("CatalogStore", () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "openui-cat-"))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const local = (): Config => ({
    source: { kind: "local", root: REPO },
    links: { rawBase: "r/", blobBase: "b/" },
    cacheDir: dir,
    ttlMs: 60_000,
  });

  it("builds lazily from the source and serves cleaned records by reference code", async () => {
    const cfg = local();
    const store = new CatalogStore(new Source(cfg), cfg, { entries: [], apps: [] });
    const [a, b] = await Promise.all([store.get(), store.get()]);
    expect(a).toBe(b);
    expect(a.byKey.has("1000000099")).toBe(true);
    const rec = await store.record("1641945550");
    expect(rec.title).toBe("Acme Persona Carousel");
    expect(rec.fields.Prompt).toBeUndefined();
    expect(rec.fields["player.style"]).toBeUndefined();
    expect(await store.record("7777777777")).toBeNull();
  });

  it("drops the upstream prompt from records that 0.2.2 left in the cache", async () => {
    const cfg = local();
    const src = new Source(cfg);
    await new CatalogStore(src, cfg, { entries: [], apps: [] }).get();
    const f = path.join(dir, "catalog", "v2", src.cacheId, "records", "shots.json");
    const recs = JSON.parse(fs.readFileSync(f, "utf8"));
    recs["1641945550"].fields.Prompt = "Use Open UI to look at the shot.";
    const store = new CatalogStore(src, cfg, { entries: [], apps: [] });
    await store.get();
    fs.writeFileSync(f, JSON.stringify(recs));
    expect((await store.record("1641945550")).fields.Prompt).toBeUndefined();
  });

  it("still serves records when the cache folder was deleted under a running server", async () => {
    const cfg = local();
    const store = new CatalogStore(new Source(cfg), cfg, { entries: [], apps: [] });
    await store.get();
    fs.rmSync(path.join(dir, "catalog"), { recursive: true, force: true });
    const rec = await store.record("1641945550");
    expect(rec.title).toBe("Acme Persona Carousel");
    expect(rec.fields.Prompt).toBeUndefined();
  });

  it("builds the catalog when the cache folder cannot be written", async () => {
    const file = path.join(dir, "not-a-folder");
    fs.writeFileSync(file, "");
    const cfg = { ...local(), cacheDir: file };
    const store = new CatalogStore(new Source(cfg), cfg, { entries: [], apps: [] });
    expect((await store.get()).byKey.has("1641945550")).toBe(true);
    expect((await store.record("1641945550")).title).toBe("Acme Persona Carousel");
  });

  it("rebuilds a cached catalog of the wrong shape", async () => {
    const cfg: Config = { ...local(), source: { kind: "remote", rawBase: "https://x.example/" } };
    const get = (async (u: string) => new Response(fs.readFileSync(path.join(REPO, decodeURIComponent(u.slice(18)))))) as unknown as typeof fetch;
    const make = () => new CatalogStore(new Source(cfg, get), cfg, { entries: [], apps: [] });
    await make().get();
    const f = path.join(dir, "catalog", "v2", new Source(cfg).cacheId, "catalog.json");
    const old = JSON.parse(fs.readFileSync(f, "utf8"));
    for (const e of old.entries) delete e.long; // as 0.2.3 wrote it
    for (const bad of [{ builtAt: Date.now() }, null, [], old]) {
      fs.writeFileSync(f, JSON.stringify(bad));
      expect((await make().get()).byKey.get("1641945550")?.long).toEqual(expect.any(String));
    }
  });

  it("searches the catalog that 0.2.3 left when there is no network, and replaces it once there is", async () => {
    const cfg: Config = { ...local(), source: { kind: "remote", rawBase: "https://x.example/" } };
    let up = true;
    const get = (async (u: string) => {
      if (!up) throw new Error("offline");
      return new Response(fs.readFileSync(path.join(REPO, decodeURIComponent(u.slice(18)))));
    }) as unknown as typeof fetch;
    const make = () => new CatalogStore(new Source(cfg, get, []), cfg, { entries: ["1000000099"], apps: [] });
    await make().get();
    const f = path.join(dir, "catalog", "v2", new Source(cfg).cacheId, "catalog.json");
    const old = JSON.parse(fs.readFileSync(f, "utf8"));
    for (const e of old.entries) delete e.long; // as 0.2.3 wrote it
    fs.writeFileSync(f, JSON.stringify(old));
    fs.rmSync(path.join(dir, "files"), { recursive: true, force: true });
    up = false;
    const c = await make().get();
    expect(c.stale).toBe(true);
    expect(c.byKey.has("1000000099")).toBe(false);
    expect(search(c, { query: "persona carousel" }).results[0].key).toBe("1641945550");
    expect(excerpt(c.byKey.get("1641945550")!, "haptic")).toBe("");
    expect(JSON.parse(fs.readFileSync(f, "utf8"))).toEqual(old);
    const { long: _, ...bare } = c.byKey.get("1641945550")!;
    for (const entries of [[{}], [{ ...bare, tags: undefined }], [{ ...bare, long: 5 }], [{ ...bare, title: null }]]) {
      fs.writeFileSync(f, JSON.stringify({ ...old, entries }));
      await expect(make().get()).rejects.toThrow(/Cannot reach/);
    }
    up = true;
    fs.writeFileSync(f, JSON.stringify({ ...old, entries: [{ ...bare, long: "New." }, ...old.entries.slice(1)] })); // old in part
    expect(await make().get()).toMatchObject({ stale: false });
    expect(JSON.parse(fs.readFileSync(f, "utf8")).entries.map((e: { long?: string }) => typeof e.long)).not.toContain("undefined");
  });

  it("finds a record that the cached records miss, because the catalog is newer than they are", async () => {
    const cfg = local();
    const src = new Source(cfg);
    const store = new CatalogStore(src, cfg, { entries: [], apps: [] });
    await store.get();
    const f = path.join(dir, "catalog", "v2", src.cacheId, "records", "shots.json");
    for (const old of [{ "1000000016": { title: "Old" } }, {}, [], 5]) {
      fs.writeFileSync(f, JSON.stringify(old));
      const s = new CatalogStore(src, cfg, { entries: [], apps: [] });
      await s.get();
      fs.writeFileSync(f, JSON.stringify(old));
      expect((await s.record("1641945550")).title).toBe("Acme Persona Carousel");
    }
  });

  it("skips a section whose index upstream no longer has", async () => {
    const cfg = local();
    const real = new Source(cfg);
    const src = {
      cacheId: "gone",
      json: async (p: string) => {
        if (p === "library/index/motion.json") throw new SourceError("Not found in Open UI: motion.json", true);
        return real.json(p);
      },
    } as unknown as Source;
    const c = await new CatalogStore(src, cfg, { entries: [], apps: [] }).get();
    expect(c.sections).toEqual(["shots", "appsites", "apps"]);
    expect(c.byKey.has("1641945550")).toBe(true);
  });

  it("still fails when upstream is unreachable and nothing is cached", async () => {
    const cfg = local();
    const src = {
      cacheId: "down",
      json: async () => {
        throw new SourceError("Cannot reach Open UI at x: timeout");
      },
    } as unknown as Source;
    await expect(new CatalogStore(src, cfg, { entries: [], apps: [] }).get()).rejects.toThrow(/Cannot reach/);
  });
});

describe("denylist", () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "openui-deny-"))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const none = { entries: [], apps: [] };
  let online = true;
  const store = (d: { entries: string[]; apps: string[] }, ttlMs = 60_000) => {
    const cfg: Config = { source: { kind: "remote", rawBase: "https://x.example/" }, links: { rawBase: "r/", blobBase: "b/" }, cacheDir: dir, ttlMs };
    const get = (async (u: string) => {
      if (!online) return new Response("", { status: 403 });
      const f = path.join(REPO, decodeURIComponent(u.slice("https://x.example/".length)));
      return fs.existsSync(f) ? new Response(fs.readFileSync(f)) : new Response("", { status: 404 });
    }) as unknown as typeof fetch;
    return new CatalogStore(new Source(cfg, get, []), cfg, d);
  };
  beforeEach(() => (online = true));

  it("applies to a catalog that is still fresh on disk", async () => {
    expect((await store(none).get()).byKey.has("1641945550")).toBe(true);
    const later = store({ entries: ["shots/2202"], apps: ["Glow Studio"] });
    const c = await later.get();
    expect(c.byKey.has("1641945550")).toBe(false);
    expect(c.byLegacy.has("shots/2202")).toBe(false);
    expect(c.entries.some((e) => e.app === "Glow Studio")).toBe(false);
    expect(await later.record("1641945550")).toBeNull();
    expect((await store({ entries: [], apps: ["acme health"] }).get()).apps).toEqual({ "Atlas Bank": expect.any(String) });
  });
  it("applies to the catalog on disk that answers when upstream is gone", async () => {
    await store(none).get();
    fs.rmSync(path.join(dir, "files"), { recursive: true });
    online = false;
    const c = await store({ entries: ["1641945550"], apps: [] }, 0).get();
    expect(c.stale).toBe(true);
    expect(c.byKey.has("1641945550")).toBe(false);
  });
  it("lifts a removal at once when the list no longer has it", async () => {
    await store({ entries: ["1641945550"], apps: [] }).get();
    expect((await store(none).get()).byKey.has("1641945550")).toBe(true);
  });
  it("knows a removed entry by its code and by its old number", async () => {
    const c = await store({ entries: ["shots/2202"], apps: [] }).get();
    expect([...c.removed].sort()).toEqual(["1641945550", "shots/2202"]);
  });
  it("forgives spaces, capitals and leading zeros in the list", async () => {
    for (const written of [" 1000000016 ", "shots/16", "Shots/0016", "shots/00016 "]) {
      const c = await store({ entries: [written], apps: [] }).get();
      expect(c.byKey.has("1000000016"), written).toBe(false);
      expect(c.byKey.has("1641945550"), written).toBe(true);
      expect(c.removed.has("1000000016") && c.removed.has("shots/0016"), written).toBe(true);
    }
    expect((await store({ entries: [], apps: [" acme HEALTH "] }).get()).entries.some((e) => e.app === "Acme Health")).toBe(false);
    expect((await store({ entries: ["", " "], apps: [""] }).get()).entries).toHaveLength(6);
  });
});

describe("withoutRemoved", () => {
  const md = [
    "# Acme", "", "Intro.", "",
    "- [Shots 1641945550](b/guides/references/1641945550/DESIGN.md) · Swiping pages.",
    "- [Shots 1000000016](b/guides/references/1000000016/DESIGN.md) · Tapping Next.",
    "", "## Patterns", "",
    "### [Persona](b/guides/references/1641945550/DESIGN.md)", "", "Text of the removed entry.", "",
    "### [Onboarding](b/guides/references/1000000016/DESIGN.md)", "", "Text that stays.", "",
    "## Checks", "", "- by-app/Acme/shots/2202-acme/video.mp4", "- by-app/Acme/shots/22021-other/video.mp4",
  ].join("\n");
  it("cuts the lines and the sections of removed entries, and nothing else", () => {
    const out = withoutRemoved(md, new Set(["1641945550", "shots/2202"]));
    expect(out).not.toMatch(/1641945550|Swiping|Persona|removed entry|2202-acme/);
    for (const kept of ["# Acme", "Intro.", "Tapping Next.", "## Patterns", "Onboarding", "Text that stays.", "## Checks", "22021-other"]) expect(out).toContain(kept);
  });
  it("returns the text as it is when nothing is removed", () => {
    expect(withoutRemoved(md, new Set())).toBe(md);
  });
});

describe("CatalogStore with stale upstream data", () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "openui-stale-"))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const cfg = (): Config => ({
    source: { kind: "remote", rawBase: "https://raw.example/" },
    links: { rawBase: "r/", blobBase: "b/" },
    cacheDir: dir,
    ttlMs: 24 * 3600 * 1000,
  });
  const fake = (stale: boolean) =>
    ({
      cacheId: "test",
      json: async (p: string) => ({ data: read(p), stale }),
    }) as unknown as Source;

  it("does not persist a catalog built from stale data, so the next process retries upstream", async () => {
    const first = await new CatalogStore(fake(true), cfg(), { entries: [], apps: [] }).get();
    expect(first.stale).toBe(true);
    const second = await new CatalogStore(fake(false), cfg(), { entries: [], apps: [] }).get();
    expect(second.stale).toBe(false);
  });

  it("retries within minutes, not after the full TTL, in the same process", async () => {
    let stale = true;
    const src = {
      cacheId: "test",
      json: async (p: string) => ({ data: read(p), stale }),
    } as unknown as Source;
    const store = new CatalogStore(src, cfg(), { entries: [], apps: [] });
    expect((await store.get()).stale).toBe(true);
    stale = false;
    vi.useFakeTimers({ now: Date.now() + 6 * 60 * 1000 });
    try {
      expect((await store.get()).stale).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("serves a catalog cached on disk by this version, keyed by reference code", async () => {
    await new CatalogStore(fake(false), cfg(), { entries: [], apps: [] }).get();
    const broken = { cacheId: "test", json: async () => Promise.reject(new Error("must not fetch")) } as unknown as Source;
    const c = await new CatalogStore(broken, cfg(), { entries: [], apps: [] }).get();
    expect(c.byLegacy.get("shots/2202")!.key).toBe("1641945550");
    expect(c.sections).toEqual(["shots", "motion", "appsites", "apps"]);
  });
});
