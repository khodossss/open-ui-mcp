import fs from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { CatalogStore, SECTIONS } from "./catalog.js";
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

const id = z.string().describe('Entry id: section and ID together, e.g. "shots/2202", "snippets/040", "storyboards/067". Preserve leading zeros.');

export function createServer(ctx: t.Ctx): McpServer {
  const server = new McpServer(
    { name: "open-ui", version: packageVersion() },
    {
      instructions:
        "Open UI (21ar/open-ui) is a library of 2,500+ UI interactions from 500+ apps for designers and AI agents. " +
        "Use it to decide how an interface should respond to input: find references with search, list_apps or list_tags, " +
        "read the app guide (get_app) and the entry guide (get_entry), look at the frames (get_image), then adapt the pattern " +
        "to the user's own components and design tokens. open_ui_guide returns the full agent manual (AI.md).",
    },
  );
  const ro = { readOnlyHint: true, openWorldHint: true };

  server.registerTool(
    "open_ui_guide",
    {
      description:
        "Open UI's agent manual (AI.md): how to find a precise reference, turn it into working UI (state, layout, motion, visual style, accessibility, resilience), how the measurements were taken, and what to report on completion.",
      annotations: ro,
    },
    () => run(() => t.openUiGuide(ctx)),
  );

  server.registerTool(
    "search",
    {
      description:
        "Search Open UI entries (shots, snippets, motion, storyboards, appsites) by words in title, interaction tags, app and short description. Filter by section, tags (all must match, e.g. Swipe, Carousel, Spring Physics), app or category. Returns ids for get_entry.",
      inputSchema: {
        query: z.string().optional().describe("Words to match, e.g. 'swipe carousel picker'"),
        section: z.enum(SECTIONS).optional(),
        tags: z.array(z.string()).optional().describe("Interaction tags that must all be present"),
        app: z.string().optional().describe("Exact app name, e.g. 'Bevel'"),
        category: z.string().optional().describe("App Store category, e.g. 'Health & Fitness'"),
        limit: z.number().int().min(1).max(50).optional().describe("Default 10"),
      },
      annotations: ro,
    },
    (a) => run(() => t.searchTool(ctx, a)),
  );

  server.registerTool(
    "list_apps",
    {
      description: "Browse apps from APPS.md (name, category, guide, entry count). Filter by part of the name or by category; paged.",
      inputSchema: {
        query: z.string().optional(),
        category: z.string().optional(),
        offset: z.number().int().min(0).optional(),
        limit: z.number().int().min(1).max(200).optional().describe("Default 50"),
      },
      annotations: ro,
    },
    (a) => run(() => t.listApps(ctx, a)),
  );

  server.registerTool(
    "list_tags",
    { description: "Interaction tags (gestures, components, effects) with entry counts, from browse/tags.md.", annotations: ro },
    () => run(() => t.listTags(ctx)),
  );

  server.registerTool(
    "get_app",
    {
      description: "The app guide (DESIGN.md): priorities, interaction vocabulary, input and response, patterns to study, with links to its entries.",
      inputSchema: { name: z.string().describe("App name as in APPS.md; case-insensitive, a unique part of the name works") },
      annotations: ro,
    },
    (a) => run(() => t.getApp(ctx, a.name)),
  );

  server.registerTool(
    "get_entry",
    {
      description:
        "The entry guide (DESIGN.md) for a recording: behavior, video observations, interaction anatomy, implementation checks and image references, plus its media links.",
      inputSchema: { id },
      annotations: ro,
    },
    (a) => run(() => t.getEntry(ctx, a.id)),
  );

  server.registerTool(
    "get_record",
    {
      description: "The entry's JSON record from library/index (all upstream fields: descriptions, prompt, tags, media), without player HTML.",
      inputSchema: { id },
      annotations: ro,
    },
    (a) => run(() => t.getRecord(ctx, a.id)),
  );

  server.registerTool(
    "get_snippet_code",
    {
      description: "The full Swift source of a snippet (snippets/* only). Read it, then translate the behavior to the project's framework.",
      inputSchema: { id },
      annotations: ro,
    },
    (a) => run(() => t.getSnippetCode(ctx, a.id)),
  );

  server.registerTool(
    "get_image",
    {
      description:
        "Look at an entry's image: index 0 is the poster (first displayed frame); storyboards also have frames S1, S2… in order. Returns the image and its image notes.",
      inputSchema: { id, index: z.number().int().min(0).optional().describe("Image index from get_entry; default 0") },
      annotations: ro,
    },
    (a) => run(() => t.getImage(ctx, a.id, a.index ?? 0)),
  );

  return server;
}
