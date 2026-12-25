import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createContext, createServer } from "../src/server.js";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "repo");
const BLOB = "https://github.com/21ar/open-ui/blob/main/";
const RAW = "https://raw.githubusercontent.com/21ar/open-ui/main/";
let dir: string;
let client: Client;

type Part = { type: string; text?: string; data?: string; mimeType?: string };
async function call(name: string, args: Record<string, unknown> = {}) {
  const r = (await client.callTool({ name, arguments: args })) as { content: Part[]; isError?: boolean };
  return { ...r, text: r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n") };
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "openui-srv-"));
  const ctx = createContext({ OPEN_UI_SOURCE: REPO, OPEN_UI_CACHE_DIR: dir }, { entries: ["shots/0099"], apps: [] });
  const server = createServer(ctx);
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
});
afterAll(async () => {
  await client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("tools", () => {
  it("lists the eight tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["get_app", "get_entry", "get_image", "get_record", "list_apps", "list_tags", "open_ui_guide", "search"].sort(),
    );
  });

  it("gives every tool a title and read-only, non-destructive hints (Claude directory policy 5.E)", async () => {
    const { tools } = await client.listTools();
    for (const t of tools) {
      expect(t.annotations, t.name).toMatchObject({ title: expect.any(String), readOnlyHint: true, destructiveHint: false });
    }
  });

  it("open_ui_guide returns AI.md verbatim with absolute links", async () => {
    const r = await call("open_ui_guide");
    expect(r.text).toContain("# Open UI for agents");
    expect(r.text).toContain(`[apps](${BLOB}APPS.md)`);
    expect(r.text).toContain("[measurements](#measurements)");
  });

  it("search returns ranked entries with reference codes and legacy ids", async () => {
    const r = await call("search", { query: "carousel" });
    expect(r.isError).toBeFalsy();
    expect(r.text).toMatch(/2 matches/);
    expect(r.text).toContain("**1641945550** (shots/2202)");
    expect(r.text.indexOf("1641945550")).toBeLessThan(r.text.indexOf("1000000016"));
    expect(r.text).toContain("Horizontal swiping carousel to pick a companion.");
    expect(r.text).not.toContain("1000000099");
  });

  it("search filters by a section given as text", async () => {
    const r = await call("search", { section: "appsites" });
    expect(r.text).toContain("**3000000100**");
    expect(r.text).toMatch(/1 matches/);
  });

  it("list_apps filters APPS.md rows by header columns and drops the icon column", async () => {
    const r = await call("list_apps", { category: "finance" });
    expect(r.text).toContain(`[Atlas Bank](${BLOB}browse/app-atlas-bank-22222222.md) | 4000000002 | Finance`);
    expect(r.text).toContain("App | Reference | Category | Design | Entries");
    expect(r.text).not.toContain("Acme Health");
    expect(r.text).not.toContain("<img");
    expect(r.text).toMatch(/1 of 1 apps/);
    const page = await call("list_apps", { limit: 1, offset: 1 });
    expect(page.text).toContain("Atlas Bank");
    expect(page.text).toMatch(/next offset: 2/);
  });

  it("list_tags returns browse/tags.md", async () => {
    const r = await call("list_tags");
    expect(r.text).toContain(`[Carousel](${BLOB}browse/tag-carousel-f1f842e1.md) · 2`);
  });

  it("get_app finds an app case-insensitively or by unique part of its name", async () => {
    for (const name of ["acme health", "Health"]) {
      const r = await call("get_app", { name });
      expect(r.text).toContain("# Acme Health");
      expect(r.text).toContain(`(${BLOB}guides/references/1000000016/DESIGN.md)`);
    }
    const bad = await call("get_app", { name: "zzz" });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/Unknown app/);
  });

  it("get_entry returns the guide plus pointers to media and record", async () => {
    const r = await call("get_entry", { id: "1641945550" });
    expect(r.text).toContain("# Shots 1641945550 · Acme Persona Carousel");
    expect(r.text).toContain(`[Acme Health](${BLOB}guides/apps/acme-health-11111111/DESIGN.md)`);
    expect(r.text).toContain("Reference code: 1641945550 (legacy shots/2202)");
    expect(r.text).toContain(`${RAW}library/by-app/Acme%20Health/shots/2202-acme-persona-carousel/image-0.png`);
    expect(r.text).toContain(`${RAW}library/by-app/Acme%20Health/shots/2202-acme-persona-carousel/video.mp4`);
    expect(r.text).toContain('get_record("1641945550")');
    expect(r.text).toContain('get_image("1641945550", 0)');
    expect(r.text).not.toContain("cdn.example");
  });

  it("get_entry resolves legacy ids, with or without leading zeros, and rejects unknown or denied ones", async () => {
    expect((await call("get_entry", { id: "shots/2202" })).text).toContain("# Shots 1641945550");
    expect((await call("get_entry", { id: "shots/16" })).text).toContain("# Shots 1000000016");
    const unknown = await call("get_entry", { id: "shots/9999" });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toContain("ten-digit reference codes");
    expect((await call("get_entry", { id: "shots/0099" })).isError).toBe(true);
    expect((await call("get_entry", { id: "1000000099" })).isError).toBe(true);
  });

  it("get_entry builds a summary when an entry has no guide", async () => {
    const r = await call("get_entry", { id: "motion/199" });
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain("# Glow Studio Brand Reel");
    expect(r.text).toContain("2000000199 · motion/199");
  });

  it("omits the reference-code line and legacy suffix for entries without a code", async () => {
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "openui-old-"));
    const old = path.join(dir2, "repo");
    fs.cpSync(REPO, old, { recursive: true });
    const f = path.join(old, "library/index/shots.json");
    fs.writeFileSync(f, JSON.stringify(JSON.parse(fs.readFileSync(f, "utf8")).map(({ reference_code, ...r }: { reference_code: string }) => r)));
    const srv = createServer(createContext({ OPEN_UI_SOURCE: old, OPEN_UI_CACHE_DIR: path.join(dir2, "cache") }, { entries: [], apps: [] }));
    const [a, b] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: "old", version: "0" });
    await Promise.all([srv.connect(a), c.connect(b)]);
    try {
      const r = (await c.callTool({ name: "get_entry", arguments: { id: "shots/0016" } })) as { content: Part[] };
      const t = r.content.map((x) => x.text ?? "").join("\n");
      expect(t).toContain('get_record("shots/0016")');
      expect(t).not.toContain("Reference code:");
      const s = (await c.callTool({ name: "search", arguments: { query: "onboarding" } })) as { content: Part[] };
      expect(s.content[0].text).toContain("- **shots/0016** · ");
    } finally {
      await c.close();
      fs.rmSync(dir2, { recursive: true, force: true });
    }
  });

  it("get_record returns the cleaned upstream record", async () => {
    const r = await call("get_record", { id: "shots/2202" });
    expect(r.text).toContain('"reference_code": "1641945550"');
    expect(r.text).toContain('"Prompt": "Build a carousel."');
    expect(r.text).not.toContain("media-controller");
  });

  it("get_image labels the type from the bytes, not the extension", async () => {
    const r = await call("get_image", { id: "3000000100" });
    expect(r.content.find((c) => c.type === "image")!.mimeType).toBe("image/jpeg");
  });

  it("get_image returns the poster as an image with its notes", async () => {
    const r = await call("get_image", { id: "1641945550" });
    const img = r.content.find((c) => c.type === "image")!;
    expect(img.mimeType).toBe("image/png");
    expect(Buffer.from(img.data!, "base64").subarray(1, 4).toString()).toBe("PNG");
    expect(r.text).toContain("Poster notes");
    expect((await call("get_image", { id: "1641945550", index: 5 })).isError).toBe(true);
  });
});
