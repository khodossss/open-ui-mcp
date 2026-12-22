import os from "node:os";
import path from "node:path";

export const UPSTREAM_RAW = "https://raw.githubusercontent.com/21ar/open-ui/main/";
export const UPSTREAM_BLOB = "https://github.com/21ar/open-ui/blob/main/";

export interface LinkBases {
  rawBase: string;
  blobBase: string;
}

export type SourceSpec = { kind: "remote"; rawBase: string } | { kind: "local"; root: string };

export interface Config {
  source: SourceSpec;
  links: LinkBases;
  cacheDir: string;
  ttlMs: number;
}

const withSlash = (s: string) => (s.endsWith("/") ? s : s + "/");

function defaultCacheDir(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): string {
  if (platform === "win32") {
    return path.join(env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "open-ui-mcp", "Cache");
  }
  if (platform === "darwin") return path.join(home, "Library", "Caches", "open-ui-mcp");
  return path.join(env.XDG_CACHE_HOME || path.join(home, ".cache"), "open-ui-mcp");
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir(),
): Config {
  const ttlHours = Number(env.OPEN_UI_TTL_HOURS);
  const ttlMs = (Number.isFinite(ttlHours) && ttlHours >= 0 && env.OPEN_UI_TTL_HOURS ? ttlHours : 24) * 3600 * 1000;
  const cacheDir = env.OPEN_UI_CACHE_DIR || defaultCacheDir(env, platform, home);
  const links: LinkBases = { rawBase: UPSTREAM_RAW, blobBase: UPSTREAM_BLOB };
  const src = env.OPEN_UI_SOURCE?.trim();

  if (!src) return { source: { kind: "remote", rawBase: UPSTREAM_RAW }, links, cacheDir, ttlMs };

  if (/^https?:\/\//i.test(src)) {
    const rawBase = withSlash(src);
    const gh = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/(.+)$/.exec(rawBase);
    const blobBase = gh ? `https://github.com/${gh[1]}/${gh[2]}/blob/${gh[3]}` : rawBase;
    return { source: { kind: "remote", rawBase }, links: { rawBase, blobBase }, cacheDir, ttlMs };
  }
  return { source: { kind: "local", root: src }, links, cacheDir, ttlMs };
}
