import fs from "node:fs/promises";
import path from "node:path";
import type { Config } from "./config.js";
import { loadDenylist, type Denylist } from "./denylist.js";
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
  /** Codes and section/IDs that the denylist took out, for texts that still name them. */
  removed: Set<string>;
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

const wordsOf = (s: unknown) => lc(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Words that say nothing about an interaction, but occur inside most entries ("to" in "button"). */
const FILLER = new Set(
  "a an and are at by do does for from how i in is it my of on or that the this to what when which with".split(" "),
);

/** Every word is compared with every entry: a pasted page of text must not hold up the other calls. */
const MAX_WORDS = 24;

/** Whether a text has the word, or the same word in plural or singular. */
const hasWord = (t: string, words: Set<string>) => words.has(t) || words.has(`${t}s`) || (t.endsWith("s") && words.has(t.slice(0, -1)));

/** How well a query word matches a text: 4 the whole word, 2 the start of a word, 1 inside a word, 0 not at all. */
function matchLevel(token: string, words: Set<string>): number {
  if (hasWord(token, words)) return 4;
  let inside = 0;
  for (const w of words) {
    const at = w.indexOf(token);
    if (at === 0) return 2;
    if (at > 0) inside = 1;
  }
  return inside;
}

/**
 * Filler words in the name of an app that the query names in full: 1 for "on" with the app On, 1 for "find my map" with Find My.
 * `sure` is false for a single word in the middle of a query, as in "swipe on card".
 */
function fillersInName(name: string[], query: string[]): { count: number; sure: boolean } {
  const count = name.filter((w) => FILLER.has(w)).length;
  const at = (i: number) => name.every((w, k) => query[i + k] === w);
  const starts = count ? query.map((_, i) => i).filter(at) : [];
  if (!starts.length) return { count: 0, sure: false };
  return { count, sure: name.length > 1 || starts.some((i) => i === 0 || i === query.length - 1) };
}

interface Field {
  words: Set<string>;
  weight: number;
}

/** The words of an entry by field, and all of them in one text: most entries can be ruled out by it at once. */
interface Words {
  fields: Field[];
  text: string;
}

/** Split once per entry: a search looks at every entry. */
const splitEntries = new WeakMap<CatalogEntry, Words>();

function splitEntry(e: CatalogEntry): Words {
  let split = splitEntries.get(e);
  if (!split) {
    const fields = [
      { words: new Set(wordsOf(e.title)), weight: 3 },
      { words: new Set(e.tags.flatMap(wordsOf)), weight: 2 },
      { words: new Set(wordsOf(e.app)), weight: 2 },
      { words: new Set(wordsOf(e.description)), weight: 1 },
    ];
    split = { fields, text: fields.flatMap((f) => [...f.words]).join(" ") };
    splitEntries.set(e, split);
  }
  return split;
}

/** The part of a word that singular and plural share, as in hasWord. */
const stem = (t: string) => (t.endsWith("s") ? t.slice(0, -1) : t);

/** Entries matching any query word: those with more of the words first, then the better matches. */
export function search(cat: Catalog, o: SearchOptions): { total: number; full: number; results: CatalogEntry[] } {
  const words = wordsOf(o.query);
  const all = [...new Set(words)];
  const meaningful = all.filter((t) => !FILLER.has(t));
  const tokens = (meaningful.length ? meaningful : all).slice(0, MAX_WORDS);
  // Two neighbouring words may be one in an entry: "drop down" in "Dropdown Menu". joined[i] is tokens[i] with the next one.
  const joined = tokens.slice(1).map((t, i) => tokens[i] + t);
  const dropped = meaningful.length > 0 && meaningful.length < all.length;
  const want = (o.tags ?? []).map(lc);
  const limit = Math.min(Math.max(o.limit ?? 10, 1), 50);
  const scored: { e: CatalogEntry; found: number; named: number; score: number }[] = [];
  for (const e of cat.entries) {
    if (o.section && e.section !== lc(o.section)) continue;
    if (o.app && lc(e.app) !== lc(o.app)) continue;
    if (o.category && lc(e.category) !== lc(o.category)) continue;
    const tags = e.tags.map(lc);
    if (!want.every((t) => tags.includes(t))) continue;
    let score = 0;
    let named = 0; // filler words that name the app of the entry
    let found = 0; // query words the entry has, as a word or as the start of one
    if (tokens.length) {
      const { fields, text } = splitEntry(e);
      const pairs = joined.map((p) => (text.includes(stem(p)) ? fields.map((f) => hasWord(p, f.words)) : undefined));
      tokens.forEach((t, k) => {
        if (!pairs[k] && !pairs[k - 1] && !text.includes(stem(t))) return;
        const levels = fields.map((f, i) => (pairs[k]?.[i] || pairs[k - 1]?.[i] ? 4 : matchLevel(t, f.words)));
        if (Math.max(...levels) >= 2) found++;
        fields.forEach((f, i) => (score += f.weight * levels[i]));
      });
      if (dropped) {
        const { count, sure } = fillersInName(wordsOf(e.app), words);
        score += count * 8; // as a whole word in the app name
        if (sure) named = count;
      }
      if (score === 0) continue;
    }
    scored.push({ e, found, named, score });
  }
  const order = (s: Section) => cat.sections.indexOf(s);
  scored.sort((a, b) => b.found + b.named - a.found - a.named || b.score - a.score || order(a.e.section) - order(b.e.section) || a.e.key.localeCompare(b.e.key));
  return {
    total: scored.length,
    full: scored.filter((s) => s.found === tokens.length).length,
    results: scored.slice(0, limit).map((s) => s.e),
  };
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
  removed: new Set(),
  stale: d.stale,
});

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
    if (!this.cat && disk && this.cfg.source.kind === "remote" && Date.now() - disk.builtAt < this.cfg.ttlMs) {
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

/** The cache is a file that anything may have changed: one of another shape counts as none. */
const isCatalog = (d: DiskCatalog | null): d is DiskCatalog =>
  isObject(d) && typeof d.builtAt === "number" && Array.isArray(d.entries) && Array.isArray(d.sections) && isObject(d.apps) && isObject(d.images);

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}
