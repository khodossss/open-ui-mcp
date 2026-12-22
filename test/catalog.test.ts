import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CatalogStore, buildCatalog, cleanRecord, resolveKey, search, suggest, SECTIONS } from "../src/catalog.js";
import { Source } from "../src/source.js";
import type { Config } from "../src/config.js";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "repo");
const read = (p: string) => JSON.parse(fs.readFileSync(path.join(REPO, p), "utf8"));
const indexes = Object.fromEntries(SECTIONS.map((s) => [s, read(`library/index/${s}.json`)]));
const guides = read("guides/index.json");
const deny = { entries: ["shots/0099"], apps: [] };
const cat = buildCatalog(indexes, guides, deny);

describe("buildCatalog", () => {
  it("keeps one entry per record across the five sections, minus the denylist", () => {
    expect(cat.entries.map((e) => e.key).sort()).toEqual(
      ["appsites/100", "motion/199", "shots/0016", "shots/2202", "snippets/040", "storyboards/067"].sort(),
    );
  });
  it("reduces records to upstream fields with repo media paths", () => {
    const e = cat.byKey.get("shots/2202")!;
    expect(e).toMatchObject({
      section: "shots",
      id: "2202",
      title: "Acme Persona Carousel",
      app: "Acme Health",
      category: "Health & Fitness",
      description: "Horizontal swiping carousel to pick a companion.",
      guide: "guides/shots/2202/DESIGN.md",
    });
    expect(e.tags).toContain("Carousel");
    expect(e.media).toEqual([
      "library/by-app/Acme Health/shots/2202-acme-persona-carousel/image-0.png",
      "library/by-app/Acme Health/shots/2202-acme-persona-carousel/video.mp4",
    ]);
  });
  it("uses motion_tags and falls back to Meta Description", () => {
    expect(cat.byKey.get("motion/199")!.tags).toEqual(["3D", "Logo", "Brand Identity"]);
    expect(cat.byKey.get("storyboards/067")!.description).toBe("Storyboard of a card swiped into a bucket.");
  });
  it("drops denylisted apps", () => {
    const c = buildCatalog(indexes, guides, { entries: [], apps: ["glow studio"] });
    expect(c.entries.some((e) => e.app === "Glow Studio")).toBe(false);
  });
});

describe("cleanRecord", () => {
  it("strips player HTML and unwraps Framer code blocks", () => {
    const r = cleanRecord(read("library/index/snippets.json")[0]);
    expect(r.fields.Embed).toBeUndefined();
    expect(r.fields.Pro).toBe("import SwiftUI\n// full code");
    expect(r.fields.Free).toContain("with PRO");
    expect(r.fields.Code).toBe("import SwiftUI\n// full code");
    const s = cleanRecord(read("library/index/storyboards.json")[0]);
    expect(s.fields["Embed Visible"]).toBeUndefined();
    expect(s.fields["Shot Player"]).toBeUndefined();
  });
});

describe("search", () => {
  it("ranks title hits first and counts all matches", () => {
    const r = search(cat, { query: "carousel" });
    expect(r.results[0].key).toBe("shots/2202");
    expect(r.total).toBe(2);
  });
  it("requires every tag in the filter, case-insensitively", () => {
    expect(search(cat, { tags: ["swipe", "TAP"] }).results.map((e) => e.key)).toEqual(["shots/2202"]);
  });
  it("filters by section, app and category", () => {
    expect(search(cat, { section: "snippets" }).results.map((e) => e.key)).toEqual(["snippets/040"]);
    expect(search(cat, { app: "glow studio" }).total).toBe(3);
    expect(search(cat, { category: "entertainment" }).results.map((e) => e.key)).toEqual(["storyboards/067"]);
  });
  it("caps the limit at 50 and returns nothing for no match", () => {
    expect(search(cat, { query: "zzzz" }).total).toBe(0);
    expect(search(cat, { limit: 1 }).results).toHaveLength(1);
  });
});

describe("resolveKey / suggest", () => {
  it("accepts exact keys, other separators and missing leading zeros", () => {
    expect(resolveKey(cat, "shots/2202")).toBe("shots/2202");
    expect(resolveKey(cat, "Shots 16")).toBe("shots/0016");
    expect(resolveKey(cat, "snippets/40")).toBe("snippets/040");
    expect(resolveKey(cat, "shots/9999")).toBeNull();
    expect(resolveKey(cat, "nonsense")).toBeNull();
  });
  it("suggests nearby keys", () => {
    expect(suggest(cat, "carousel")).toContain("shots/2202");
  });
});

describe("CatalogStore", () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "openui-cat-"))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("builds lazily from the source and serves cleaned records", async () => {
    const cfg: Config = {
      source: { kind: "local", root: REPO },
      links: { rawBase: "r/", blobBase: "b/" },
      cacheDir: dir,
      ttlMs: 60_000,
    };
    const store = new CatalogStore(new Source(cfg), cfg, { entries: [], apps: [] });
    const [a, b] = await Promise.all([store.get(), store.get()]);
    expect(a).toBe(b);
    expect(a.byKey.has("shots/0099")).toBe(true);
    const rec = await store.record("snippets/040");
    expect(rec.fields.Pro).toBe("import SwiftUI\n// full code");
    expect(await store.record("shots/7777")).toBeNull();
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
});
