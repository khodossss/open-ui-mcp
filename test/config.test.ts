import { describe, expect, it } from "vitest";
import path from "node:path";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("defaults to upstream main on GitHub", () => {
    const c = loadConfig({}, "linux", "/home/u");
    expect(c.source).toEqual({ kind: "remote", rawBase: "https://raw.githubusercontent.com/21ar/open-ui/main/" });
    expect(c.links.blobBase).toBe("https://github.com/21ar/open-ui/blob/main/");
    expect(c.links.rawBase).toBe("https://raw.githubusercontent.com/21ar/open-ui/main/");
    expect(c.ttlMs).toBe(24 * 3600 * 1000);
  });
  it("picks per-OS cache dirs", () => {
    expect(loadConfig({ LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" }, "win32", "C:\\Users\\u").cacheDir).toBe(
      path.join("C:\\Users\\u\\AppData\\Local", "open-ui-mcp", "Cache"),
    );
    expect(loadConfig({}, "darwin", "/Users/u").cacheDir).toBe(path.join("/Users/u", "Library", "Caches", "open-ui-mcp"));
    expect(loadConfig({ XDG_CACHE_HOME: "/x" }, "linux", "/home/u").cacheDir).toBe(path.join("/x", "open-ui-mcp"));
    expect(loadConfig({}, "linux", "/home/u").cacheDir).toBe(path.join("/home/u", ".cache", "open-ui-mcp"));
    expect(loadConfig({ OPEN_UI_CACHE_DIR: "/c" }, "linux", "/home/u").cacheDir).toBe("/c");
  });
  it("accepts a raw.githubusercontent fork and derives blob links", () => {
    const c = loadConfig({ OPEN_UI_SOURCE: "https://raw.githubusercontent.com/me/fork/abc123" }, "linux", "/h");
    expect(c.source).toEqual({ kind: "remote", rawBase: "https://raw.githubusercontent.com/me/fork/abc123/" });
    expect(c.links.blobBase).toBe("https://github.com/me/fork/blob/abc123/");
  });
  it("accepts a local checkout path and keeps public links", () => {
    const c = loadConfig({ OPEN_UI_SOURCE: "C:\\src\\open-ui" }, "win32", "C:\\h");
    expect(c.source).toEqual({ kind: "local", root: "C:\\src\\open-ui" });
    expect(c.links.blobBase).toBe("https://github.com/21ar/open-ui/blob/main/");
  });
  it("reads TTL hours", () => {
    expect(loadConfig({ OPEN_UI_TTL_HOURS: "1" }, "linux", "/h").ttlMs).toBe(3600 * 1000);
  });
});
