// Fills OUT/cache so that no run pays for the first catalog download: node warm.mjs OUT
import path from "node:path";
import { createContext } from "../../dist/server.js";
import { searchTool } from "../../dist/tools.js";
const ctx = createContext({ ...process.env, OPEN_UI_CACHE_DIR: path.join(path.resolve(process.argv[2]), "cache") });
console.log((await searchTool(ctx, { query: "swipe delete", limit: 5 })).content[0].text);
