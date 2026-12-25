import fs from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { CatalogStore, KNOWN_SECTIONS } from "./catalog.js";
import { loadConfig } from "./config.js";
import { loadDenylist, type Denylist } from "./denylist.js";
import { Source } from "./source.js";
import * as t from "./tools.js";

export function packageVersion(): string {
  try {
    return JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
  } catch {
    return "0.0.0";
  }
}

export function createContext(env: NodeJS.ProcessEnv = process.env, deny: Denylist = loadDenylist()): t.Ctx {
  const cfg = loadConfig(env);
  const source = new Source(cfg);
  return { cfg, source, store: new CatalogStore(source, cfg, deny), deny };
}

async function run(fn: () => Promise<t.ToolResult>): Promise<t.ToolResult> {
  try {
    return await fn();
  } catch (e) {
    return { content: [{ type: "text", text: (e as Error).message }], isError: true };
  }
}

const id = z
  .string()
  .describe('Ten-digit reference code, e.g. "1641945550". A legacy section/ID such as "shots/2202" also works (preserve leading zeros).');

export function createServer(ctx: t.Ctx): McpServer {
  const server = new McpServer(
    { name: "open-ui", version: packageVersion() },
    {
      instructions:
        "Open UI (21ar/open-ui) is a library of 2,400+ UI interactions from 500+ apps for designers and AI agents. " +
        "Use it to decide how an interface should respond to input: find references with search, list_apps or list_tags, " +
        "read the app guide (get_app) and the entry guide (get_entry), look at the frames (get_image), then adapt the pattern " +
        "to the user's own components and design tokens. Entries are identified by ten-digit reference codes. " +
        "open_ui_guide returns the full agent manual (AI.md).",
    },
  );
  const ro = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, openWorldHint: true });

  server.registerTool(
    "open_ui_guide",
    {
      description:
        "Open UI's agent manual (AI.md): how to find a precise reference, turn it into working UI (state, layout, motion, visual style, accessibility, resilience), how the measurements were taken, and what to report on completion.",
      annotations: ro("Read the Open UI agent manual"),
    },
    () => run(() => t.openUiGuide(ctx)),
  );

  server.registerTool(
    "search",
    {
      description:
        "Search Open UI entries (shots, motion, appsites, apps) by words in title, interaction tags, app and short description. Filter by section, tags (all must match, e.g. Swipe, Carousel, Spring Physics), app or category. Returns reference codes for get_entry.",
      inputSchema: {
        query: z.string().optional().describe("Words to match, e.g. 'swipe carousel picker'"),
        section: z.string().optional().describe(`Collection, e.g. ${KNOWN_SECTIONS.join(", ")}`),
        tags: z.array(z.string()).optional().describe("Interaction tags that must all be present"),
        app: z.string().optional().describe("Exact app name, e.g. 'Bevel'"),
        category: z.string().optional().describe("App Store category, e.g. 'Health & Fitness'"),
        limit: z.number().int().min(1).max(50).optional().describe("Default 10"),
      },
      annotations: ro("Search Open UI entries"),
    },
    (a) => run(() => t.searchTool(ctx, a)),
  );

  server.registerTool(
    "list_apps",
    {
      description: "Browse apps from APPS.md (name, reference code, category, guide, entry count). Filter by part of the name or by category; paged.",
      inputSchema: {
        query: z.string().optional(),
        category: z.string().optional(),
        offset: z.number().int().min(0).optional(),
        limit: z.number().int().min(1).max(200).optional().describe("Default 50"),
      },
      annotations: ro("List Open UI apps"),
    },
    (a) => run(() => t.listApps(ctx, a)),
  );

  server.registerTool(
    "list_tags",
    { description: "Interaction tags (gestures, components, effects) with entry counts, from browse/tags.md.", annotations: ro("List interaction tags") },
    () => run(() => t.listTags(ctx)),
  );

  server.registerTool(
    "get_app",
    {
      description: "The app guide (DESIGN.md): priorities, interaction vocabulary, input and response, patterns to study, with links to its entries.",
      inputSchema: { name: z.string().describe("App name as in APPS.md; case-insensitive, a unique part of the name works") },
      annotations: ro("Read an app guide"),
    },
    (a) => run(() => t.getApp(ctx, a.name)),
  );

  server.registerTool(
    "get_entry",
    {
      description:
        "The entry guide (DESIGN.md) for a recording: behavior, video observations, interaction anatomy, implementation checks and image references, plus its media links.",
      inputSchema: { id },
      annotations: ro("Read an entry guide"),
    },
    (a) => run(() => t.getEntry(ctx, a.id)),
  );

  server.registerTool(
    "get_record",
    {
      description: "The entry's JSON record from library/index (all upstream fields: descriptions, prompt, tags, media), without player HTML.",
      inputSchema: { id },
      annotations: ro("Read an entry record"),
    },
    (a) => run(() => t.getRecord(ctx, a.id)),
  );

  server.registerTool(
    "get_image",
    {
      description:
        "Look at an entry's image: index 0 is the poster (first displayed frame); some entries have more images in order. Returns the image and its image notes.",
      inputSchema: { id, index: z.number().int().min(0).optional().describe("Image index from get_entry; default 0") },
      annotations: ro("View an entry image"),
    },
    (a) => run(() => t.getImage(ctx, a.id, a.index ?? 0)),
  );

  return server;
}
