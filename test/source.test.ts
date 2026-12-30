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

describe("Source retries", () => {
  const seq = (...rs: (() => Response)[]) => {
    let i = 0;
    return vi.fn(async () => rs[Math.min(i++, rs.length - 1)]());
  };
  const status = (n: number) => () => new Response("", { status: n });
  const src = (f: unknown, ttlMs?: number) => new Source(cfg(ttlMs), f as typeof fetch, [0, 0]);

  it("tries again after a temporary error when nothing is cached", async () => {
    for (const first of [status(503), status(429), () => { throw new TypeError("fetch failed"); }]) {
      fs.rmSync(path.join(dir, "files"), { recursive: true, force: true });
      const f = seq(first, () => ok("hello"));
      expect(await src(f).text("a.md")).toEqual({ data: "hello", stale: false });
      expect(f).toHaveBeenCalledTimes(2);
    }
  });
  it("gives up after three attempts and names the status", async () => {
    const f = seq(status(503));
    await expect(src(f).text("a.md")).rejects.toThrow(/HTTP 503/);
    expect(f).toHaveBeenCalledTimes(3);
  });
  it("does not repeat a request that cannot succeed", async () => {
    for (const n of [403, 404]) {
      const f = seq(status(n));
      await expect(src(f).text("a.md")).rejects.toBeInstanceOf(SourceError);
      expect(f).toHaveBeenCalledTimes(1);
    }
    const slow = vi.fn(async () => { throw new DOMException("timed out", "TimeoutError"); });
    await expect(src(slow).text("a.md")).rejects.toThrow(/timed out/);
    expect(slow).toHaveBeenCalledTimes(1);
  });
  it("answers from an expired cache at once instead of waiting for retries", async () => {
    await src(seq(() => ok("hello")), 0).text("a.md");
    const f = seq(status(503));
    expect(await src(f, 0).text("a.md")).toEqual({ data: "hello", stale: true });
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("Source with a damaged answer or cache", () => {
  const portal = () => new Response("<html>Log in to Wi-Fi</html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8", etag: '"w"' } });
  const plain = () => new Response("<html>Log in to Wi-Fi</html>", { status: 200 });
  const src = (f: () => Response, ttlMs?: number) => new Source(cfg(ttlMs), vi.fn(async () => f()) as unknown as typeof fetch, []);
  const cached = () => path.join(dir, "files", src(portal).cacheId, "a.json");

  it("does not keep a login page in place of a file", async () => {
    await expect(src(portal).text("a.md")).rejects.toThrow(/web page/);
    expect(await src(() => ok("hello")).text("a.md")).toEqual({ data: "hello", stale: false });
    for (const f of [portal, plain]) {
      await expect(src(f).json("a.json")).rejects.toBeInstanceOf(SourceError);
      expect(fs.existsSync(cached())).toBe(false);
    }
  });
  it("answers from the expired copy when the new one is not JSON, and keeps that copy", async () => {
    await src(() => ok("[1]")).json("a.json");
    expect(await src(plain, 0).json("a.json")).toEqual({ data: [1], stale: true });
    expect(fs.readFileSync(cached(), "utf8")).toBe("[1]");
  });
  it("downloads again when the cached copy is damaged, without If-None-Match", async () => {
    await src(() => ok("[1]")).json("a.json");
    fs.writeFileSync(cached(), "[1");
    const f = vi.fn(async (_u: string, _o: { headers: Record<string, string> }) => ok("[2]"));
    expect(await new Source(cfg(), f as unknown as typeof fetch).json("a.json")).toEqual({ data: [2], stale: false });
    expect(f.mock.calls[0][1].headers["If-None-Match"]).toBeUndefined();
  });
  it("treats an unreadable meta file as no cache", async () => {
    await src(() => ok("[1]")).json("a.json");
    for (const bad of ["null", "{}", "5"]) {
      fs.writeFileSync(cached() + ".meta.json", bad);
      expect(await src(() => ok("[2]")).json("a.json")).toEqual({ data: [2], stale: false });
    }
  });
});

describe("Source defaults", () => {
  it("waits and tries again without being told to", async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn(async () => new Response("", { status: 503 }));
      const r = expect(new Source(cfg(), f as unknown as typeof fetch).text("a.md")).rejects.toThrow(/HTTP 503/);
      await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(3), { timeout: 5000 });
      await r;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Source with a cache folder that cannot be written", () => {
  it("says so once on stderr", async () => {
    const say = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      vi.resetModules();
      const fresh = await import("../src/source.js");
      const file = path.join(dir, "not-a-folder");
      fs.writeFileSync(file, "");
      const s = new fresh.Source({ ...cfg(), cacheDir: file }, (async () => ok("hello")) as unknown as typeof fetch);
      await s.text("a.md");
      await s.text("b.md");
      expect(say).toHaveBeenCalledTimes(1);
      expect(say.mock.calls[0][0]).toMatch(/cannot write its cache/);
    } finally {
      say.mockRestore();
    }
  });
  it("answers after a 304 whose date cannot be saved", async () => {
    await new Source(cfg(0), (async () => ok("hello")) as unknown as typeof fetch).text("a.md");
    const rename = vi.spyOn(fs.promises, "rename").mockRejectedValue(Object.assign(new Error("no"), { code: "ENOSPC" }));
    try {
      const s = new Source(cfg(0), (async () => new Response(null, { status: 304 })) as unknown as typeof fetch);
      expect(await s.text("a.md")).toEqual({ data: "hello", stale: false });
      expect(rename).toHaveBeenCalled();
    } finally {
      rename.mockRestore();
    }
  });
  it("returns the download anyway", async () => {
    const file = path.join(dir, "not-a-folder");
    fs.writeFileSync(file, "");
    const s = new Source({ ...cfg(), cacheDir: file }, (async () => ok("hello")) as unknown as typeof fetch);
    expect(await s.text("a.md")).toEqual({ data: "hello", stale: false });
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
