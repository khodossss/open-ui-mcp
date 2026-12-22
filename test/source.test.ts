import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Source, SourceError } from "../src/source.js";
import type { Config } from "../src/config.js";

const RAW = "https://raw.example/open-ui/main/";
let dir: string;
const cfg = (ttlMs = 60_000): Config => ({
  source: { kind: "remote", rawBase: RAW },
  links: { rawBase: RAW, blobBase: RAW },
  cacheDir: dir,
  ttlMs,
});

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "openui-src-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const ok = (body: string, etag = '"v1"') =>
  new Response(body, { status: 200, headers: { etag } });

describe("Source (remote)", () => {
  it("downloads once, then serves fresh cache without a request", async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => ok("hello"));
    const s = new Source(cfg(), f as unknown as typeof fetch);
    expect((await s.text("AI.md")).data).toBe("hello");
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe(RAW + "AI.md");
    const again = await new Source(cfg(), f as unknown as typeof fetch).text("AI.md");
    expect(again).toEqual({ data: "hello", stale: false });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("revalidates an expired entry with If-None-Match and reuses it on 304", async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => ok("hello"));
    await new Source(cfg(0), f as unknown as typeof fetch).text("AI.md");
    const g = vi.fn(async (_u: string, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>)["If-None-Match"]).toBe('"v1"');
      return new Response(null, { status: 304 });
    });
    const r = await new Source(cfg(0), g as unknown as typeof fetch).text("AI.md");
    expect(r).toEqual({ data: "hello", stale: false });
    expect(g).toHaveBeenCalledTimes(1);
  });

  it("serves stale cache when the network fails", async () => {
    await new Source(cfg(0), (async () => ok("hello")) as unknown as typeof fetch).text("AI.md");
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect(await new Source(cfg(0), down).text("AI.md")).toEqual({ data: "hello", stale: true });
  });

  it("throws a SourceError naming the URL when there is no cache and no network", async () => {
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const p = new Source(cfg(), down).text("library/index/shots.json");
    await expect(p).rejects.toBeInstanceOf(SourceError);
    await expect(p).rejects.toThrow(RAW + "library/index/shots.json");
  });

  it("reports 404 as not found", async () => {
    const nf = (async () => new Response("nope", { status: 404 })) as unknown as typeof fetch;
    await expect(new Source(cfg(), nf).text("guides/x/DESIGN.md")).rejects.toThrow(/Not found in Open UI/);
  });

  it("encodes path segments with spaces", async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => ok("x"));
    await new Source(cfg(), f as unknown as typeof fetch).bytes("library/by-app/LG Electronics/a.png");
    expect(f.mock.calls[0][0]).toBe(RAW + "library/by-app/LG%20Electronics/a.png");
  });

  it("refuses paths that escape the repository", async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => ok("x"));
    await expect(new Source(cfg(), f as unknown as typeof fetch).text("../secret")).rejects.toBeInstanceOf(SourceError);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("Source (local)", () => {
  it("reads files from a checkout", async () => {
    fs.mkdirSync(path.join(dir, "repo", "guides"), { recursive: true });
    fs.writeFileSync(path.join(dir, "repo", "guides", "a.md"), "local");
    const s = new Source({ ...cfg(), source: { kind: "local", root: path.join(dir, "repo") } });
    expect(await s.text("guides/a.md")).toEqual({ data: "local", stale: false });
    await expect(s.text("guides/missing.md")).rejects.toThrow(/Not found in Open UI/);
  });
});

describe("Source body failures", () => {
  const broken = () =>
    new Response(new ReadableStream({ start: (c) => c.error(new Error("terminated")) }), { status: 200, headers: { etag: '"v2"' } });

  it("serves stale cache when the body fails mid-download", async () => {
    await new Source(cfg(0), (async () => ok("hello")) as unknown as typeof fetch).text("AI.md");
    expect(await new Source(cfg(0), (async () => broken()) as unknown as typeof fetch).text("AI.md")).toEqual({
      data: "hello",
      stale: true,
    });
  });

  it("names the URL when the body fails and nothing is cached", async () => {
    await expect(new Source(cfg(), (async () => broken()) as unknown as typeof fetch).text("AI.md")).rejects.toThrow(
      RAW + "AI.md",
    );
  });
});

describe("writeFileAtomic", () => {
  it("retries a rename refused by Windows and leaves no temp files", async () => {
    const { writeFileAtomic } = await import("../src/source.js");
    const fsp = await import("node:fs/promises");
    const real = fsp.default.rename;
    let calls = 0;
    const spy = vi.spyOn(fsp.default, "rename").mockImplementation(async (a, b) => {
      if (calls++ === 0) throw Object.assign(new Error("busy"), { code: "EPERM" });
      return real(a, b);
    });
    const f = path.join(dir, "sub", "x.json");
    await writeFileAtomic(f, "data");
    spy.mockRestore();
    expect(fs.readFileSync(f, "utf8")).toBe("data");
    expect(fs.readdirSync(path.dirname(f))).toEqual(["x.json"]);
  });
});
