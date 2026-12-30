import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Config } from "./config.js";

export interface Fetched<T> {
  data: T;
  /** True when upstream could not be reached and an expired cached copy was served. */
  stale: boolean;
}

export class SourceError extends Error {
  constructor(
    message: string,
    /** True when the file does not exist upstream (as opposed to upstream being unreachable). */
    readonly notFound = false,
  ) {
    super(message);
    this.name = "SourceError";
  }
}

interface Meta {
  etag?: string;
  fetchedAt: number;
}

const TIMEOUT_MS = 120_000;
/** Waits before the second and third attempt when there is nothing cached to answer from. */
const RETRY_DELAYS_MS = [400, 1500];

/** An HTTP status that may go away on its own. */
const isTemporary = (status: number) => status === 429 || status >= 500;

function checkPath(repoPath: string): string {
  const p = repoPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!p || p.split("/").some((s) => s === ".." || s === "")) throw new SourceError(`Invalid Open UI path: ${repoPath}`);
  return p;
}

/** Reads upstream Open UI files: from GitHub (with a disk cache) or from a local checkout. */
export class Source {
  /** Stable id of the configured source; separates caches of different sources. */
  readonly cacheId: string;
  private readonly cacheRoot: string;

  constructor(
    private readonly cfg: Config,
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
    private readonly retryDelays: readonly number[] = RETRY_DELAYS_MS,
  ) {
    const key = cfg.source.kind === "remote" ? cfg.source.rawBase : cfg.source.root;
    this.cacheId = createHash("sha1").update(key).digest("hex").slice(0, 12);
    this.cacheRoot = path.join(cfg.cacheDir, "files", this.cacheId);
  }

  url(repoPath: string): string {
    const p = checkPath(repoPath);
    if (this.cfg.source.kind === "local") return path.join(this.cfg.source.root, ...p.split("/"));
    return this.cfg.source.rawBase + p.split("/").map(encodeURIComponent).join("/");
  }

  text(repoPath: string): Promise<Fetched<string>> {
    return this.read(repoPath, (b) => b.toString("utf8"));
  }

  bytes(repoPath: string): Promise<Fetched<Buffer>> {
    return this.read(repoPath, (b) => b);
  }

  /** A parsed JSON file. One that does not parse is never kept, and a damaged cached copy is downloaded again. */
  json<T>(repoPath: string): Promise<Fetched<T>> {
    return this.read(repoPath, (b) => JSON.parse(b.toString("utf8")) as T);
  }

  private async read<T>(repoPath: string, parse: (b: Buffer) => T): Promise<Fetched<T>> {
    const p = checkPath(repoPath);
    if (this.cfg.source.kind === "remote") return this.remote(p, parse);
    let data: Buffer;
    try {
      data = await fs.readFile(this.url(p));
    } catch {
      throw new SourceError(`Not found in Open UI: ${this.url(p)}`, true);
    }
    return { data: parse(data), stale: false };
  }

  private async remote<T>(p: string, parse: (b: Buffer) => T): Promise<Fetched<T>> {
    const url = this.url(p);
    const file = path.join(this.cacheRoot, ...p.split("/"));
    const metaFile = file + ".meta.json";
    const cached = await readCache(file, metaFile, parse);

    if (cached && Date.now() - cached.meta.fetchedAt < this.cfg.ttlMs) return { data: cached.data, stale: false };

    for (let attempt = 0; ; attempt++) {
      let temporary = true; // a broken connection, unless a status says otherwise
      try {
        const headers: Record<string, string> = {};
        if (cached?.meta.etag) headers["If-None-Match"] = cached.meta.etag;
        const res = await this.fetchImpl(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (res.status === 304 && cached) {
          await bestEffort(writeMeta(metaFile, { etag: cached.meta.etag, fetchedAt: Date.now() }));
          return { data: cached.data, stale: false };
        }
        if (res.status === 404) throw new SourceError(`Not found in Open UI: ${url}`, true);
        if (!res.ok) {
          temporary = isTemporary(res.status);
          throw new Error(`HTTP ${res.status}`);
        }
        // Upstream has no web pages: this is a login page of a network, or an error page of a proxy.
        if (/^text\/html\b/i.test(res.headers.get("content-type") ?? "")) throw new Error("got a web page instead of the file");
        const body = Buffer.from(await res.arrayBuffer());
        const data = parse(body);
        const meta = { etag: res.headers.get("etag") ?? undefined, fetchedAt: Date.now() };
        await bestEffort(writeFileAtomic(file, body).then(() => writeMeta(metaFile, meta)));
        return { data, stale: false };
      } catch (e) {
        if (e instanceof SourceError) throw e;
        if (cached) return { data: cached.data, stale: true };
        const again = temporary && (e as Error).name !== "TimeoutError" && attempt < this.retryDelays.length;
        if (!again) throw new SourceError(`Cannot reach Open UI at ${url}: ${(e as Error).message}`);
        await new Promise((r) => setTimeout(r, this.retryDelays[attempt]));
      }
    }
  }
}

let warned = false;

/** The cache only saves time: a full disk or a read-only folder must not cost the answer. Says so once, on stderr. */
export async function bestEffort(write: Promise<void>): Promise<void> {
  try {
    await write;
  } catch (e) {
    if (!warned) console.error(`open-ui-mcp cannot write its cache, so it downloads files again: ${(e as Error).message}`);
    warned = true;
  }
}

async function readCache<T>(file: string, metaFile: string, parse: (b: Buffer) => T): Promise<{ data: T; meta: Meta } | null> {
  try {
    const [data, metaText] = await Promise.all([fs.readFile(file), fs.readFile(metaFile, "utf8")]);
    const meta = JSON.parse(metaText) as Meta;
    return typeof meta.fetchedAt === "number" ? { data: parse(data), meta } : null;
  } catch {
    return null;
  }
}

async function writeMeta(metaFile: string, meta: Meta): Promise<void> {
  await writeFileAtomic(metaFile, JSON.stringify(meta));
}

/** Write via a temp file and rename, so a killed process or a parallel reader never sees a partial file. */
export async function writeFileAtomic(file: string, data: string | Buffer): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await fs.writeFile(tmp, data);
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, file);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (attempt >= 5 || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) {
        await fs.rm(tmp, { force: true });
        throw e;
      }
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
    }
  }
}
