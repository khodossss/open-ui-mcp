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

  async text(repoPath: string): Promise<Fetched<string>> {
    const r = await this.bytes(repoPath);
    return { data: r.data.toString("utf8"), stale: r.stale };
  }

  async bytes(repoPath: string): Promise<Fetched<Buffer>> {
    const p = checkPath(repoPath);
    if (this.cfg.source.kind === "local") {
      try {
        return { data: await fs.readFile(this.url(p)), stale: false };
      } catch {
        throw new SourceError(`Not found in Open UI: ${this.url(p)}`, true);
      }
    }
    return this.remote(p);
  }

  private async remote(p: string): Promise<Fetched<Buffer>> {
    const url = this.url(p);
    const file = path.join(this.cacheRoot, ...p.split("/"));
    const metaFile = file + ".meta.json";
    const cached = await readCache(file, metaFile);

    if (cached && Date.now() - cached.meta.fetchedAt < this.cfg.ttlMs) return { data: cached.data, stale: false };

    let res: Response;
    let data: Buffer;
    try {
      const headers: Record<string, string> = {};
      if (cached?.meta.etag) headers["If-None-Match"] = cached.meta.etag;
      res = await this.fetchImpl(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 304 && cached) {
        await writeMeta(metaFile, { etag: cached.meta.etag, fetchedAt: Date.now() });
        return { data: cached.data, stale: false };
      }
      if (res.status === 404) throw new SourceError(`Not found in Open UI: ${url}`, true);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (e instanceof SourceError) throw e;
      if (cached) return { data: cached.data, stale: true };
      throw new SourceError(`Cannot reach Open UI at ${url}: ${(e as Error).message}`);
    }

    await writeFileAtomic(file, data);
    await writeMeta(metaFile, { etag: res.headers.get("etag") ?? undefined, fetchedAt: Date.now() });
    return { data, stale: false };
  }
}

async function readCache(file: string, metaFile: string): Promise<{ data: Buffer; meta: Meta } | null> {
  try {
    const [data, meta] = await Promise.all([fs.readFile(file), fs.readFile(metaFile, "utf8")]);
    return { data, meta: JSON.parse(meta) as Meta };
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
