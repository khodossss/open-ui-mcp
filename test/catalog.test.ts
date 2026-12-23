import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CatalogStore, buildCatalog, cleanRecord, resolveKey, search, sectionsOf, suggest } from "../src/catalog.js";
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
  it("strips player HTML without touching the cached original", () => {
    const rec = read("library/index/shots.json")[0];
    const r = cleanRecord(rec);
    expect(r.fields["player.style"]).toBeUndefined();
    expect(r.fields.Prompt).toBe("Build a carousel.");
    expect(rec.fields["player.style"]).toBeDefined();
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
    expect(rec.fields.Prompt).toBe("Build a carousel.");
    expect(rec.fields["player.style"]).toBeUndefined();
    expect(await store.record("7777777777")).toBeNull();
  });

  it("skips a section whose index upstream no longer has", async () => {
    const cfg = local();
    const real = new Source(cfg);
    const src = {
      cacheId: "gone",
      text: async (p: string) => {
        if (p === "library/index/motion.json") throw new SourceError("Not found in Open UI: motion.json", true);
        return real.text(p);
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
      text: async () => {
        throw new SourceError("Cannot reach Open UI at x: timeout");
      },
    } as unknown as Source;
    await expect(new CatalogStore(src, cfg, { entries: [], apps: [] }).get()).rejects.toThrow(/Cannot reach/);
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
      text: async (p: string) => ({ data: fs.readFileSync(path.join(REPO, p), "utf8"), stale }),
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
      text: async (p: string) => ({ data: fs.readFileSync(path.join(REPO, p), "utf8"), stale }),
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
    const broken = { cacheId: "test", text: async () => Promise.reject(new Error("must not fetch")) } as unknown as Source;
    const c = await new CatalogStore(broken, cfg(), { entries: [], apps: [] }).get();
    expect(c.byLegacy.get("shots/2202")!.key).toBe("1641945550");
    expect(c.sections).toEqual(["shots", "motion", "appsites", "apps"]);
  });
});
