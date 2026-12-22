import path from "node:path";
import type { LinkBases } from "./config.js";

const MEDIA = /\.(png|jpe?g|gif|webp|svg|mp4|mov|swift)$/i;

/** Repo-root path for a link found in `fromFile`, or null when it is not a repo-relative link. */
export function toRepoPath(href: string, fromFile: string): string | null {
  if (!href || href.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) return null;
  const clean = href.split("#")[0];
  let decoded: string;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    decoded = clean;
  }
  const joined = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), decoded));
  if (joined.startsWith("..")) return null;
  return joined.replace(/^\.\//, "");
}

export function repoUrl(repoPath: string, links: LinkBases): string {
  const encoded = repoPath.split("/").map(encodeURIComponent).join("/");
  return (MEDIA.test(repoPath) ? links.rawBase : links.blobBase) + encoded;
}

function rewriteOne(href: string, fromFile: string, links: LinkBases): string {
  const p = toRepoPath(href, fromFile);
  if (p === null) return href;
  const hash = href.includes("#") ? href.slice(href.indexOf("#")) : "";
  return repoUrl(p, links) + hash;
}

/** Rewrite relative links in upstream Markdown/HTML so they work outside the repository. */
export function rewriteLinks(md: string, fromFile: string, links: LinkBases): string {
  return md
    .replace(/\]\(([^)\s]+)\)/g, (_m, href: string) => `](${rewriteOne(href, fromFile, links)})`)
    .replace(/\b(src|href)="([^"]+)"/g, (_m, attr: string, href: string) => `${attr}="${rewriteOne(href, fromFile, links)}"`);
}
