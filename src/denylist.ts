import fs from "node:fs";

/** Entries and apps removed on a rights holder's request; shipped with the package. */
export interface Denylist {
  entries: string[];
  apps: string[];
}

export function loadDenylist(): Denylist {
  try {
    const raw = JSON.parse(fs.readFileSync(new URL("../denylist.json", import.meta.url), "utf8"));
    return { entries: raw.entries ?? [], apps: raw.apps ?? [] };
  } catch {
    return { entries: [], apps: [] };
  }
}
