import fs from "node:fs/promises";
import path from "node:path";
import type { Config } from "./config.js";
import { loadDenylist, type Denylist } from "./denylist.js";
import { search } from "./search.js";
import { SourceError, bestEffort, writeFileAtomic, type Source } from "./source.js";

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
  /** The short description: the one that lists show. */
  description: string;
  /** The long description, as plain text: searched, and quoted when only it has a word. */
  long: string;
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
  /** Codes and section/IDs that the denylist took out, for texts that still name them. */
  removed: Set<string>;
  stale: boolean;
}

const lc = (s: unknown) => String(s ?? "").toLowerCase();
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Text of an HTML field. */
const plain = (v: unknown) =>
  str(v)
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#39|rsquo|quot|nbsp|amp);/g, (_, n: string) => ({ "#39": "'", rsquo: "'", quot: '"', nbsp: " ", amp: "&" })[n]!)
    .replace(/\s+/g, " ")
    .trim();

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
  const sections = Object.keys(indexes);
  const entries: CatalogEntry[] = [];
  for (const section of sections) {
    for (const r of indexes[section] ?? []) {
      const legacy = `${section}/${r.id}`;
      const key = str(r.reference_code) || legacy;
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
        long: plain(f["Long Description"]),
        guide: guides.entries?.[key] ?? guides.legacy_entries?.[legacy] ?? guides.entries?.[legacy] ?? null,
        media: (r.media ?? []).map((m: any) => m?.file).filter(Boolean).map((file: string) => `library/${file}`),
      });
    }
  }
  const apps = guides.apps ?? {};
  return withoutDenied({ entries, ...index(entries), sections, apps, images: guides.images ?? {}, removed: new Set(), stale }, deny);
}

/** One spelling for an id written by hand: "Shots/16 " is shots/0016. */
const plainId = (id: string) => lc(id).trim().replace(/\/0+(?=\d+$)/, "/");

/** The catalog minus the denylist. Applied to every catalog that is served: one on disk may be older than the list. */
function withoutDenied(cat: Catalog, deny: Denylist): Catalog {
  if (!deny.entries.length && !deny.apps.length) return cat;
  const denied = new Set(deny.entries.map(plainId).filter(Boolean));
  const deniedApps = new Set(deny.apps.map((a) => lc(a).trim()).filter(Boolean));
  const removed = new Set([...cat.removed, ...denied]);
  const entries = cat.entries.filter((e) => {
    if (!denied.has(plainId(e.key)) && !denied.has(plainId(e.legacy)) && !deniedApps.has(lc(e.app))) return true;
    removed.add(lc(e.key)).add(lc(e.legacy));
    return false;
  });
  const apps = Object.fromEntries(Object.entries(cat.apps).filter(([name]) => !deniedApps.has(lc(name))));
  return { ...cat, entries, ...index(entries), apps, removed };
}

/** Whether a line of upstream text names a removed entry: by its code, or by section/ID as in a link or a media path. */
export function namesRemoved(line: string, removed: Set<string>): boolean {
  const text = lc(line);
  const inWord = (c: string | undefined) => c !== undefined && /[a-z0-9_]/.test(c);
  for (const name of removed)
    for (let i = text.indexOf(name); name && i >= 0; i = text.indexOf(name, i + 1))
      if (!inWord(text[i - 1]) && !inWord(text[i + name.length])) return true;
  return false;
}

/** Upstream Markdown without the lines that name a removed entry, and without the sections under such a heading. */
export function withoutRemoved(md: string, removed: Set<string>): string {
  if (!removed.size) return md;
  let cut = 0; // level of the heading whose section is being cut
  return md
    .split("\n")
    .filter((line) => {
      const level = /^(#{1,6})\s/.exec(line)?.[1].length ?? 0;
      if (level && cut && level <= cut) cut = 0;
      const named = namesRemoved(line, removed);
      if (named && level && !cut) cut = level;
      return !cut && !named;
    })
    .join("\n");
}

/** After a stale build, try upstream again this soon instead of waiting the full TTL. */
const STALE_RETRY_MS = 5 * 60 * 1000;

/**
 * Fields this server does not pass on: player HTML, addresses at video and image hosts, links to the profiles of people,
 * and `Prompt`, which holds orders to an agent. Names of authors, studios and products, and sites of studios and products,
 * stay: they say whose work it is.
 */
const NOISE = new Set(
  ["Prompt", "Handle link", "Embed", "Embed Visible", "Shot Player", "player.style"].concat(
    ["Poster URL", "Video URL", "App Logo", "Studio Icon", "Product Icon", "Favicon"],
  ),
);
const isNoise = (field: string) => NOISE.has(field) || /^Member \d+ Link$/.test(field);

/** Upstream record without the NOISE fields; its media keep the paths in the repository, not the addresses elsewhere. */
export function cleanRecord(rec: any): any {
  const out = structuredClone(rec);
  const f = out.fields ?? {};
  for (const k of Object.keys(f)) if (isNoise(k)) delete f[k];
  for (const m of Array.isArray(out.media) ? out.media : []) {
    delete m?.url;
    delete m?.source_url;
  }
  return out;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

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

/** 0.2.3 wrote entries without the long description. Such a catalog answers only when upstream does not. */
const isOld = (d: DiskCatalog) => d.entries.some((e) => typeof e.long !== "string");

const fromDisk = (d: DiskCatalog): Catalog => {
  const entries = isOld(d) ? d.entries.map((e) => ({ ...e, long: e.long ?? "" })) : d.entries;
  return { entries, ...index(entries), sections: d.sections, apps: d.apps, images: d.images, removed: new Set(), stale: d.stale };
};

const NOTHING_DENIED: Denylist = { entries: [], apps: [] };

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
      p = this.readRecords(e.section);
      this.sections.set(e.section, p);
      p.catch(() => this.sections.delete(e.section));
    }
    let rec = (await p)[e.key];
    if (!rec) {
      // The cached records can be older than the catalog, when another program held the file during an update.
      p = this.sourceRecords(e.section);
      rec = (await p)[e.key];
      this.sections.set(e.section, p);
    }
    return rec ? cleanRecord(rec) : null; // cleaned again: the file may come from an older version of this package
  }

  /** The records of a section from the cache; from the source when the cache has none. */
  private async readRecords(section: Section): Promise<Record<string, unknown>> {
    const cached = await readJson<Record<string, unknown>>(path.join(this.dir, "records", `${section}.json`));
    return isObject(cached) ? cached : this.sourceRecords(section);
  }

  private async sourceRecords(section: Section): Promise<Record<string, unknown>> {
    return byReference(section, (await this.source.json<UpstreamRecord[]>(`library/index/${section}.json`)).data);
  }

  private async load(): Promise<Catalog> {
    const file = path.join(this.dir, "catalog.json");
    const read = await readJson<DiskCatalog>(file);
    const disk = isCatalog(read) ? read : null;
    if (!this.cat && disk && this.cfg.source.kind === "remote" && !isOld(disk) && Date.now() - disk.builtAt < this.cfg.ttlMs) {
      return this.keep(fromDisk(disk), disk.builtAt);
    }
    try {
      const guides = await this.source.json<GuidesIndex>("guides/index.json");
      const gi = guides.data;
      const parsed: Record<Section, unknown[]> = {};
      let stale = guides.stale;
      for (const section of sectionsOf(gi)) {
        let t;
        try {
          t = await this.source.json<UpstreamRecord[]>(`library/index/${section}.json`);
        } catch (e) {
          if (e instanceof SourceError && e.notFound) continue; // upstream dropped this section
          throw e;
        }
        stale ||= t.stale;
        const recs = t.data;
        parsed[section] = recs;
        const records = JSON.stringify(byReference(section, recs));
        await bestEffort(writeFileAtomic(path.join(this.dir, "records", `${section}.json`), records));
      }
      const cat = buildCatalog(parsed, gi, NOTHING_DENIED, stale); // the disk keeps all: keep() applies the denylist
      this.sections.clear();
      if (stale) return this.keepStale(cat);
      const builtAt = Date.now();
      const out: DiskCatalog = { builtAt, stale: false, sections: cat.sections, entries: cat.entries, apps: cat.apps, images: cat.images };
      await bestEffort(writeFileAtomic(file, JSON.stringify(out)));
      return this.keep(cat, builtAt);
    } catch (e) {
      const fallback = this.cat ?? (disk ? fromDisk(disk) : undefined);
      if (!fallback) throw e;
      return this.keepStale({ ...fallback, stale: true });
    }
  }

  private keep(cat: Catalog, at: number): Catalog {
    this.cat = withoutDenied(cat, this.deny);
    this.loadedAt = at;
    return this.cat;
  }

  /** Keep a stale catalog in memory only, and retry upstream after STALE_RETRY_MS. */
  private keepStale(cat: Catalog): Catalog {
    return this.keep(cat, Date.now() - this.cfg.ttlMs + Math.min(STALE_RETRY_MS, this.cfg.ttlMs));
  }
}

interface UpstreamRecord {
  id: string;
  reference_code?: string;
}

const byReference = (section: Section, recs: UpstreamRecord[]): Record<string, unknown> =>
  Object.fromEntries(recs.map((r) => [r.reference_code || `${section}/${r.id}`, cleanRecord(r)]));

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** What search needs of a cached entry; 0.2.3 wrote it without `long`. */
const isEntry = (e: unknown) =>
  isObject(e) && typeof e.key === "string" && typeof e.title === "string" && Array.isArray(e.tags) && ["string", "undefined"].includes(typeof e.long);

/** The cache is a file that anything may have changed: one of another shape counts as none. */
const isCatalog = (d: DiskCatalog | null): d is DiskCatalog =>
  isObject(d) && typeof d.builtAt === "number" && Array.isArray(d.entries) && d.entries.every(isEntry) && Array.isArray(d.sections) && isObject(d.apps) && isObject(d.images);

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}
