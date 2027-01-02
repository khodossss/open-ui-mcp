import type { Catalog, CatalogEntry, Section } from "./catalog.js";

export interface SearchOptions {
  query?: string;
  section?: Section;
  tags?: string[];
  app?: string;
  category?: string;
  limit?: number;
}

export interface SearchResult {
  /** Entries with at least one query word. */
  total: number;
  /** Entries with every query word. */
  full: number;
  results: CatalogEntry[];
  /** Query words that no entry of the catalog has, whatever the filters. */
  missing: string[];
}

const lc = (s: unknown) => String(s ?? "").toLowerCase();

/** The Unicode classes are slow, and nearly all texts do without them. */
const wordsOf = (s: unknown): string[] => lc(s).match(/[^\0-\x7f]/.test(lc(s)) ? /[\p{L}\p{N}]+/gu : /[a-z0-9]+/g) ?? [];

/** Words that say nothing about an interaction, but occur inside most entries ("to" in "button"). */
const FILLER = new Set(
  "a an and are at by do does for from how i in is it my of on or that the this to what when which with".split(" "),
);

/** A pasted page of text must not hold up the other calls. */
const MAX_WORDS = 24;
/** Names of apps and tags are looked for in this much of it. */
const MAX_TEXT = 200;

type Words = { has(w: string): boolean };

/** They look like forms of "book", "even" or "glass", but name something else: who asks for one does not want the other. */
const NOT_FORMS = new Set(
  "bearing boarding booking building canvas dating evening fasting glasses goods heading holdings incoming landing listing living marketing news rating savings setting shorts standings training winding".split(" "),
);

/** "tap" or "swip": such a verb would double its last letter before -ed and -ing, so without that it has lost an e. */
const SHORT = /^[^aeiou]+[aeiouy][^aeiouwxy]$/;

/** The common name of forms whose base no entry has: "toggl~" for toggles and toggling. */
const baseless = (w: string) => `${w.endsWith("e") && SHORT.test(w.slice(0, -1)) ? w : w.replace(/e$/, "").replace(/([^aeiou])\1$/, "$1")}~`;

/** The base of a word, when an entry has that base: "swipe" for swipes, swiped and swiping, but not "tap" for taping. */
function stem(w: string, known: Words): string {
  const [, cut = "", end] = /^(.{3,}?)(ies|ied|(?<=[osxz]|[cs]h)es|(?<!s)s|(?<!e)ed|ing)$/.exec(w) ?? [];
  if (!/[aeiouy]/.test(cut) || NOT_FORMS.has(w)) return w;
  let bases = [`${cut}e`, cut, cut.replace(/(..)([^aeiou])\2$/, "$1$2")]; // the likelier first
  if (end === "s") bases = [cut];
  else if (end === "ies" || end === "ied") bases = [`${cut}y`, `${cut}ie`];
  else if (end !== "es" && SHORT.test(cut)) bases = [`${cut}e`];
  const base = bases.find((b) => known.has(b));
  return base ? stem(base, known) : baseless(bases[0]);
}

// Ranking is BM25F: a word counts more when it is rare, when it stands in a weightier field, and when that field is short.
const TITLE = 3;
const TAGS = 2;
const APP = 2;
const TEXT = 1; // the short and the long description
const B = 0.5; // how much the length of a field matters
const K1 = 1.2; // how soon repeating a word stops helping
/** How much a word counts when it is only the start of a word of the entry, or only inside one. */
const START = 0.5;
const INSIDE = 0.1;
/** For a tag that the query has in full, times the rarity of the tag. */
const TAG_IN_FULL = 0.5;

interface Index {
  /** Every word as written, with the number of its stem. */
  words: Map<string, number>;
  stems: Map<string, number>;
  /** By number of a stem: the entries that have it, and its weighted frequency in each. */
  postings: { at: number[]; tf: number[] }[];
  /** By name: the entries of an app, and whether its name is a word that other entries use more. */
  apps: { name: string[]; at: number[]; common: boolean }[];
  tags: { name: string[]; at: number[] }[];
  titles: Map<string, number[]>;
}

const indexes = new WeakMap<CatalogEntry[], Index>();

/** Built in memory at the first search of a catalog, so nothing more has to be kept on disk in step with it. */
function indexOf(entries: CatalogEntry[]): Index {
  const built = indexes.get(entries);
  if (built) return built;
  const words: Index["words"] = new Map();
  const stems: Index["stems"] = new Map();
  const postings: Index["postings"] = [];
  const numbers = (list: string[]) =>
    list.map((w) => {
      if (!words.has(w)) words.set(w, words.size);
      return words.get(w)!;
    });
  const apps = new Map<string, number[]>();
  const tags = new Map<string, number[]>();
  const titles: Index["titles"] = new Map();
  const elsewhere = new Map<string, number>(); // entries with the word in the title or a tag, but not in the app name
  const put = (m: Map<string, number[]>, name: string, i: number) => {
    const at = m.get(name);
    if (at) at.push(i);
    else if (name) m.set(name, [i]);
  };
  const split = entries.map((e, i) => {
    const [title, app, ...tagNames] = [e.title, e.app, ...e.tags].map(wordsOf);
    put(titles, title.join(" "), i);
    put(apps, app.join(" "), i);
    for (const t of tagNames) put(tags, t.join(" "), i);
    const tagWords = tagNames.flat();
    for (const t of new Set([...title, ...tagWords])) if (!app.includes(t)) elsewhere.set(t, (elsewhere.get(t) ?? 0) + 1);
    return [title, tagWords, app, wordsOf(e.description), wordsOf(e.long)].map(numbers);
  });
  // Only now are all words known, and with them the bases.
  const stemOf: number[] = [];
  for (const w of words.keys()) {
    const s = stem(w, words);
    if (!stems.has(s)) stems.set(s, postings.push({ at: [], tf: [] }) - 1);
    words.set(w, stems.get(s)!);
    stemOf.push(stems.get(s)!);
  }
  const weights = [TITLE, TAGS, APP, TEXT, TEXT];
  const average = weights.map((_, f) => split.reduce((n, fields) => n + fields[f].length, 0) / entries.length || 1);
  split.forEach((fields, i) =>
    fields.forEach((list, f) => {
      const add = weights[f] / (1 - B + (B * list.length) / average[f]);
      for (const w of list) {
        const { at, tf } = postings[stemOf[w]];
        if (at[at.length - 1] === i) tf[tf.length - 1] += add;
        else {
          at.push(i);
          tf.push(add);
        }
      }
    }),
  );
  const index: Index = {
    words,
    stems,
    postings,
    titles,
    apps: [...apps].map(([name, at]) => ({ name: name.split(" "), at, common: (elsewhere.get(name) ?? 0) > at.length })),
    tags: [...tags].map(([name, at]) => ({ name: name.split(" "), at })),
  };
  indexes.set(entries, index);
  return index;
}

/** Where the query has the words of a name next to each other; -1 when it has not. */
const placeOf = (name: string[], query: string[]) => query.findIndex((_, i) => name.every((w, k) => query[i + k] === w));

/** Entries matching any query word: those with more of the words first, then the better matches. */
export function search(cat: Catalog, o: SearchOptions): SearchResult {
  const words = wordsOf(o.query);
  const all = [...new Set(words)];
  const meaningful = all.filter((t) => !FILLER.has(t));
  const tokens = (meaningful.length ? meaningful : all).slice(0, MAX_WORDS);
  const want = (o.tags ?? []).map(lc);
  const limit = Math.min(Math.max(o.limit ?? 10, 1), 50);
  const fits = (e: CatalogEntry) =>
    (!o.section || e.section === lc(o.section)) &&
    (!o.app || lc(e.app) === lc(o.app)) &&
    (!o.category || lc(e.category) === lc(o.category)) &&
    want.every((t) => e.tags.some((x) => lc(x) === t));

  const n = cat.entries.length;
  const score = new Float64Array(n);
  const found = new Uint8Array(n); // query words the entry has, as a word or as the start of one
  const rank = new Uint8Array(n); // found, and what counts as much as a word
  const named = new Uint8Array(n); // 1 when the query names the app of the entry
  const missing: string[] = [];
  if (tokens.length) {
    const index = indexOf(cat.entries);
    tokens.forEach((t, k) => {
      const like = new Map<number, number>(); // stems that match, and how well
      for (const [w, s] of index.words) {
        const at = w.indexOf(t);
        if (at >= 0) like.set(s, Math.max(like.get(s) ?? 0, at ? INSIDE : START));
      }
      // Two neighbouring words may be one in an entry: "drop down" in "Dropdown Menu".
      for (const w of [t, k ? tokens[k - 1] + t : "", t + (tokens[k + 1] ?? "")]) {
        const s = index.stems.get(stem(w, index.words)) ?? index.stems.get(baseless(w));
        if (s !== undefined) like.set(s, 1);
      }
      const tf = new Map<number, number>();
      const whole = new Set<number>();
      for (const [s, level] of like) {
        const p = index.postings[s];
        p.at.forEach((i, j) => {
          tf.set(i, (tf.get(i) ?? 0) + level * p.tf[j]);
          if (level >= START) whole.add(i);
        });
      }
      if (!whole.size) missing.push(t);
      const rarity = Math.log(1 + (n - tf.size + 0.5) / (tf.size + 0.5));
      for (const [i, x] of tf) score[i] += (rarity * x * (K1 + 1)) / (x + K1);
      for (const i of whole) {
        found[i]++;
        rank[i]++;
      }
    });
    const text = words.slice(0, MAX_TEXT);
    for (const { name, at, common } of index.apps) {
      const place = placeOf(name, text);
      if (place < 0) continue;
      const fillers = name.filter((w) => FILLER.has(w)).length;
      const edge = place === 0 || text.at(-1) === name[0];
      // One word in the middle, as in "swipe on card", or one that is common elsewhere, may not mean the app.
      const sure = name.length > 1 || (edge && (fillers > 0 || !common));
      for (const i of at) {
        if (sure) named[i] = 1;
        if (sure) rank[i] += fillers; // they were not among the words searched
        if (fillers) score[i] += 1;
      }
    }
    for (const { name, at } of index.tags) if (placeOf(name, text) >= 0) for (const i of at) score[i] += TAG_IN_FULL * Math.log(1 + n / at.length);
    for (const i of index.titles.get(words.join(" ")) ?? []) rank[i] += MAX_WORDS; // the query is the title
  }
  const e = cat.entries;
  const order = (i: number) => cat.sections.indexOf(e[i].section);
  const hits = e.flatMap((entry, i) => ((!tokens.length || score[i] > 0) && fits(entry) ? [i] : []));
  hits.sort((a, b) => rank[b] - rank[a] || named[b] - named[a] || score[b] - score[a] || order(a) - order(b) || (e[a].key < e[b].key ? -1 : 1));
  return {
    total: hits.length,
    full: hits.filter((i) => found[i] === tokens.length).length,
    results: hits.slice(0, limit).map((i) => e[i]),
    missing,
  };
}

/** For a result found by words of the long description alone: its sentence with the most of them. */
export function excerpt(e: CatalogEntry, query: string): string {
  const above = wordsOf([e.title, e.app, ...e.tags, e.description].join(" "));
  const asked = wordsOf(query).filter((w) => !FILLER.has(w));
  const known = new Set([...above, ...asked, ...wordsOf(e.long)]);
  const base = (w: string) => stem(w, known);
  const shown = new Set(above.map(base));
  const unseen = new Set(asked.map(base).filter((s) => !shown.has(s)));
  let best = "";
  let most = 0;
  for (const sentence of unseen.size ? e.long.split(/(?<=[.!?])\s+/) : []) {
    const has = new Set(wordsOf(sentence).map(base).filter((s) => unseen.has(s))).size;
    if (has > most) [best, most] = [sentence, has];
  }
  return best.length > 200 ? `${best.slice(0, 199).trimEnd()}…` : best;
}
