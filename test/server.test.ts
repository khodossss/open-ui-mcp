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
  it("lists the nine tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["get_app", "get_entry", "get_image", "get_record", "get_snippet_code", "list_apps", "list_tags", "open_ui_guide", "search"].sort(),
    );
  });

  it("open_ui_guide returns AI.md verbatim with absolute links", async () => {
    const r = await call("open_ui_guide");
    expect(r.text).toContain("# Open UI for agents");
    expect(r.text).toContain(`[apps](${BLOB}APPS.md)`);
    expect(r.text).toContain("[measurements](#measurements)");
  });

  it("search returns ranked entries with ids", async () => {
    const r = await call("search", { query: "carousel" });
    expect(r.isError).toBeFalsy();
    expect(r.text).toMatch(/2 matches/);
    expect(r.text.indexOf("shots/2202")).toBeLessThan(r.text.indexOf("shots/0016"));
    expect(r.text).toContain("Horizontal swiping carousel to pick a companion.");
    expect(r.text).not.toContain("shots/0099");
  });

  it("list_apps filters APPS.md rows and drops the icon column", async () => {
    const r = await call("list_apps", { category: "finance" });
    expect(r.text).toContain(`[Atlas Bank](${BLOB}browse/app-atlas-bank-22222222.md)`);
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
      expect(r.text).toContain(`(${BLOB}guides/shots/0016/DESIGN.md)`);
    }
    const bad = await call("get_app", { name: "zzz" });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/Unknown app/);
  });

  it("get_entry returns the guide plus pointers to media and record", async () => {
    const r = await call("get_entry", { id: "shots/2202" });
    expect(r.text).toContain("# Shots 2202 · Acme Persona Carousel");
    expect(r.text).toContain(`${RAW}library/by-app/Acme%20Health/shots/2202-acme-persona-carousel/image-0.png`);
    expect(r.text).toContain(`${RAW}library/by-app/Acme%20Health/shots/2202-acme-persona-carousel/video.mp4`);
    expect(r.text).toContain('get_record("shots/2202")');
    expect(r.text).toContain('get_image("shots/2202", 0)');
    expect(r.text).not.toContain("cdn.example");
  });

  it("get_entry resolves ids without leading zeros and rejects unknown or denied ones", async () => {
    expect((await call("get_entry", { id: "shots/16" })).text).toContain("# Shots 0016");
    expect((await call("get_entry", { id: "shots/9999" })).isError).toBe(true);
    expect((await call("get_entry", { id: "shots/0099" })).isError).toBe(true);
  });

  it("get_record returns the cleaned upstream record", async () => {
    const r = await call("get_record", { id: "snippets/40" });
    expect(r.text).toContain('"Short Description": "Pressing swells the plus button."');
    expect(r.text).not.toContain('"Embed"');
  });

  it("get_record points to get_snippet_code instead of repeating the source three times", async () => {
    const r = await call("get_record", { id: "snippets/040" });
    expect(r.text).not.toContain("// full code");
    expect(r.text).not.toContain("with PRO");
    for (const k of ["Code", "Pro", "Free"]) expect(r.text).toContain(`"${k}": "(Swift source: get_snippet_code(\\"snippets/040\\"))"`);
  });

  it("get_image labels the type from the bytes, not the extension", async () => {
    const r = await call("get_image", { id: "snippets/040" });
    expect(r.content.find((c) => c.type === "image")!.mimeType).toBe("image/jpeg");
  });

  it("get_snippet_code returns the full Swift source", async () => {
    const r = await call("get_snippet_code", { id: "snippets/040" });
    expect(r.text).toContain("struct PlusButtonPop");
    expect(r.text).toContain("Inspect code before integrating it.");
    expect((await call("get_snippet_code", { id: "shots/2202" })).isError).toBe(true);
  });

  it("get_image returns the poster as an image with its notes", async () => {
    const r = await call("get_image", { id: "shots/2202" });
    const img = r.content.find((c) => c.type === "image")!;
    expect(img.mimeType).toBe("image/png");
    expect(Buffer.from(img.data!, "base64").subarray(1, 4).toString()).toBe("PNG");
    expect(r.text).toContain("Poster notes");
    expect((await call("get_image", { id: "shots/2202", index: 5 })).isError).toBe(true);
  });
});

describe("record cache isolation", () => {
  it("get_record does not alter the cached record used by get_snippet_code", async () => {
    fs.renameSync(path.join(REPO, "library/by-app/Acme Health/snippets/040-acme-plus-button-pop/source.swift"), path.join(dir, "moved.swift"));
    try {
      await call("get_record", { id: "snippets/040" });
      const r = await call("get_snippet_code", { id: "snippets/040" });
      expect(r.text).toContain("// full code");
    } finally {
      fs.renameSync(path.join(dir, "moved.swift"), path.join(REPO, "library/by-app/Acme Health/snippets/040-acme-plus-button-pop/source.swift"));
    }
  });
});
