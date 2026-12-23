import fs from "node:fs/promises";
import path from "node:path";
import type { Config } from "./config.js";
import { loadDenylist, type Denylist } from "./denylist.js";
import { SourceError, writeFileAtomic, type Source } from "./source.js";

/** Sections in the order search ranks ties; upstream may add or drop sections, see sectionsOf. */
export const KNOWN_SECTIONS = ["shots", "motion", "appsites", "apps"] as const;
export type Section = string;

export interface GuidesIndex {
  apps: Record<string, string>;
  /** Reference code (or, in older upstream, section/ID) -> guide path. */
  entries: Record<string, string>;
  images: Record<string, string>;
  /** section/ID -> guide path. */
  legacy_entries?: Record<string, string>;
}

export interface CatalogEntry {
  /** Ten-digit reference code; section/ID when upstream has none. */
  key: string;
  /** Legacy section/ID, e.g. shots/2202. */
  legacy: string;
  section: Section;
  id: string;
  title: string;
  app: string;
  category: string;
  tags: string[];
  description: string;
  guide: string | null;
  /** Repo paths (`library/...`) of the record's media files, in upstream order. */
  media: string[];
}

export interface Catalog {
  entries: CatalogEntry[];
  byKey: Map<string, CatalogEntry>;
  byLegacy: Map<string, CatalogEntry>;
  sections: Section[];
  apps: Record<string, string>;
  images: Record<string, string>;
  stale: boolean;
}

export interface SearchOptions {
  query?: string;
  section?: Section;
  tags?: string[];
  app?: string;
  category?: string;
  limit?: number;
}

const lc = (s: unknown) => String(s ?? "").toLowerCase();
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Sections upstream indexes, from the legacy_entries prefixes; the known list when the index has none. */
export function sectionsOf(guides: GuidesIndex): Section[] {
  const found = new Set(Object.keys(guides.legacy_entries ?? {}).map((k) => k.split("/")[0]).filter(Boolean));
  if (!found.size) return [...KNOWN_SECTIONS];
  const known = KNOWN_SECTIONS.filter((s) => found.has(s));
  return [...known, ...[...found].filter((s) => !(KNOWN_SECTIONS as readonly string[]).includes(s)).sort()];
}

const index = (entries: CatalogEntry[]) => ({
  byKey: new Map(entries.map((e) => [e.key, e])),
  byLegacy: new Map(entries.map((e) => [e.legacy, e])),
});

/* eslint-disable @typescript-eslint/no-explicit-any */
export function buildCatalog(
  indexes: Record<Section, any[]>,
  guides: GuidesIndex,
  deny: Denylist,
  stale = false,
): Catalog {
  const denied = new Set(deny.entries.map(lc));
  const deniedApps = new Set(deny.apps.map(lc));
  const sections = Object.keys(indexes);
  const entries: CatalogEntry[] = [];
  for (const section of sections) {
    for (const r of indexes[section] ?? []) {
      const legacy = `${section}/${r.id}`;
      const key = str(r.reference_code) || legacy;
      if (denied.has(lc(key)) || denied.has(lc(legacy)) || deniedApps.has(lc(r.app))) continue;
      const f = r.fields ?? {};
      const tags = [...(r.Interaction ?? []), ...(r.motion_tags ?? [])].filter((t: unknown) => typeof t === "string");
      entries.push({
        key,
        legacy,
        section,
        id: String(r.id),
        title: str(r.title) || str(f.Title),
        app: str(r.app),
        category: str(r.Category),
        tags: [...new Set<string>(tags)],
        description: (str(f["Short Description"]) || str(f["Meta Description"]) || str(f.Intro)).slice(0, 300),
        guide: guides.entries?.[key] ?? guides.legacy_entries?.[legacy] ?? guides.entries?.[legacy] ?? null,
        media: (r.media ?? []).map((m: any) => m?.file).filter(Boolean).map((file: string) => `library/${file}`),
      });
    }
  }
  const apps = Object.fromEntries(Object.entries(guides.apps ?? {}).filter(([name]) => !deniedApps.has(lc(name))));
  return { entries, ...index(entries), sections, apps, images: guides.images ?? {}, stale };
}

/** After a stale build, try upstream again this soon instead of waiting the full TTL. */
const STALE_RETRY_MS = 5 * 60 * 1000;

const NOISE = ["Embed", "Embed Visible", "Shot Player", "player.style"];

/** Upstream record without player HTML. */
export function cleanRecord(rec: any): any {
  const out = structuredClone(rec);
  const f = out.fields ?? {};
  for (const k of NOISE) delete f[k];
  return out;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function search(cat: Catalog, o: SearchOptions): { total: number; results: CatalogEntry[] } {
  const tokens = lc(o.query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const want = (o.tags ?? []).map(lc);
  const limit = Math.min(Math.max(o.limit ?? 10, 1), 50);
  const scored: { e: CatalogEntry; score: number }[] = [];
  for (const e of cat.entries) {
    if (o.section && e.section !== lc(o.section)) continue;
    if (o.app && lc(e.app) !== lc(o.app)) continue;
    if (o.category && lc(e.category) !== lc(o.category)) continue;
    const tags = e.tags.map(lc);
    if (!want.every((t) => tags.includes(t))) continue;
    let score = 0;
    if (tokens.length) {
      const title = lc(e.title);
      const app = lc(e.app);
      const desc = lc(e.description);
      for (const t of tokens) {
        if (title.includes(t)) score += 3;
        if (tags.some((g) => g.includes(t))) score += 2;
        if (app.includes(t)) score += 2;
        if (desc.includes(t)) score += 1;
      }
      if (score === 0) continue;
    }
    scored.push({ e, score });
  }
  const order = (s: Section) => cat.sections.indexOf(s);
  scored.sort((a, b) => b.score - a.score || order(a.e.section) - order(b.e.section) || a.e.key.localeCompare(b.e.key));
  return { total: scored.length, results: scored.slice(0, limit).map((s) => s.e) };
}

/** Finds an entry by reference code, or by legacy section/ID with any separator and with or without leading zeros. */
export function resolveKey(cat: Catalog, id: string): string | null {
  const raw = id.trim();
  if (cat.byKey.has(raw)) return raw;
  const m = /^([a-z]+)\s*[/:\s#-]\s*([\w-]+)$/i.exec(raw);
  if (!m) return null;
  const section = m[1].toLowerCase();
  const exact = cat.byLegacy.get(`${section}/${m[2]}`);
  if (exact) return exact.key;
  if (/^\d+$/.test(m[2])) {
    const n = Number(m[2]);
    for (const e of cat.entries) if (e.section === section && /^\d+$/.test(e.id) && Number(e.id) === n) return e.key;
  }
  return null;
}

export function suggest(cat: Catalog, id: string): string[] {
  const tail = id.trim().split(/[/:\s#-]/).pop() ?? "";
  const byId = tail
    ? cat.entries.filter((e) => e.key.includes(tail) || e.id === tail || e.legacy.includes(id.trim().toLowerCase())).map((e) => e.key)
    : [];
  return (byId.length ? byId : search(cat, { query: id, limit: 5 }).results.map((e) => e.key)).slice(0, 5);
}

interface DiskCatalog {
  builtAt: number;
  stale: boolean;
  sections: Section[];
  entries: CatalogEntry[];
  apps: Record<string, string>;
  images: Record<string, string>;
}

const fromDisk = (d: DiskCatalog): Catalog => ({
  entries: d.entries,
  ...index(d.entries),
  sections: d.sections,
  apps: d.apps,
  images: d.images,
  stale: d.stale,
});

/** Lazily builds the catalog from upstream indexes; caches it and cleaned records on disk. */
export class CatalogStore {
  private cat?: Catalog;
  private loadedAt = 0;
  private pending?: Promise<Catalog>;
  private readonly sections = new Map<Section, Promise<Record<string, unknown>>>();
  private readonly dir: string;

  constructor(
    private readonly source: Source,
    private readonly cfg: Config,
    private readonly deny: Denylist = loadDenylist(),
  ) {
    // v2: entries keyed by reference code (upstream layout of 2026-12-23).
    this.dir = path.join(cfg.cacheDir, "catalog", "v2", source.cacheId);
  }

  get(): Promise<Catalog> {
    if (this.pending) return this.pending;
    if (this.cat && Date.now() - this.loadedAt < this.cfg.ttlMs) return Promise.resolve(this.cat);
    this.pending = this.load().finally(() => (this.pending = undefined));
    return this.pending;
  }

  async record(key: string): Promise<any | null> {
    const cat = await this.get();
    const e = cat.byKey.get(key);
    if (!e) return null;
    let p = this.sections.get(e.section);
    if (!p) {
      p = fs.readFile(path.join(this.dir, "records", `${e.section}.json`), "utf8").then((t) => JSON.parse(t));
      this.sections.set(e.section, p);
      p.catch(() => this.sections.delete(e.section));
    }
    return (await p)[e.key] ?? null;
  }

  private async load(): Promise<Catalog> {
    const file = path.join(this.dir, "catalog.json");
    const disk = await readJson<DiskCatalog>(file);
    if (!this.cat && disk && this.cfg.source.kind === "remote" && Date.now() - disk.builtAt < this.cfg.ttlMs) {
      return this.keep(fromDisk(disk), disk.builtAt);
    }
    try {
      const guides = await this.source.text("guides/index.json");
      const gi = JSON.parse(guides.data) as GuidesIndex;
      const parsed: Record<Section, unknown[]> = {};
      let stale = guides.stale;
      for (const section of sectionsOf(gi)) {
        let t;
        try {
          t = await this.source.text(`library/index/${section}.json`);
        } catch (e) {
          if (e instanceof SourceError && e.notFound) continue; // upstream dropped this section
          throw e;
        }
        stale ||= t.stale;
        const recs = JSON.parse(t.data) as { id: string; reference_code?: string }[];
        parsed[section] = recs;
        const cleaned = Object.fromEntries(recs.map((r) => [r.reference_code || `${section}/${r.id}`, cleanRecord(r)]));
        await writeFileAtomic(path.join(this.dir, "records", `${section}.json`), JSON.stringify(cleaned));
      }
      const cat = buildCatalog(parsed, gi, this.deny, stale);
      this.sections.clear();
      if (stale) return this.keepStale(cat);
      const builtAt = Date.now();
      const out: DiskCatalog = { builtAt, stale: false, sections: cat.sections, entries: cat.entries, apps: cat.apps, images: cat.images };
      await writeFileAtomic(file, JSON.stringify(out));
      return this.keep(cat, builtAt);
    } catch (e) {
      const fallback = this.cat ?? (disk ? fromDisk(disk) : undefined);
      if (!fallback) throw e;
      return this.keepStale({ ...fallback, stale: true });
    }
  }

  private keep(cat: Catalog, at: number): Catalog {
    this.cat = cat;
    this.loadedAt = at;
    return cat;
  }

  /** Keep a stale catalog in memory only, and retry upstream after STALE_RETRY_MS. */
  private keepStale(cat: Catalog): Catalog {
    return this.keep(cat, Date.now() - this.cfg.ttlMs + Math.min(STALE_RETRY_MS, this.cfg.ttlMs));
  }
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}
