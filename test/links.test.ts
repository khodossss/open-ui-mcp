import { describe, expect, it } from "vitest";
import { repoUrl, rewriteLinks, toRepoPath } from "../src/links.js";

const links = {
  rawBase: "https://raw.githubusercontent.com/21ar/open-ui/main/",
  blobBase: "https://github.com/21ar/open-ui/blob/main/",
};

describe("toRepoPath", () => {
  it("resolves relative to the file's folder", () => {
    expect(toRepoPath("../../shots/0016/DESIGN.md", "guides/apps/bevel-a2a7fc6a/DESIGN.md")).toBe(
      "guides/shots/0016/DESIGN.md",
    );
  });
  it("decodes percent-encoding", () => {
    expect(toRepoPath("library/by-app/Acute%20Calc/x.png", "APPS.md")).toBe("library/by-app/Acute Calc/x.png");
  });
  it("ignores absolute URLs and pure anchors", () => {
    expect(toRepoPath("https://example.com/a", "AI.md")).toBeNull();
    expect(toRepoPath("#measurements", "AI.md")).toBeNull();
    expect(toRepoPath("mailto:x@y.z", "AI.md")).toBeNull();
  });
});

describe("repoUrl", () => {
  it("uses blob for pages and raw for media, encoding each segment", () => {
    expect(repoUrl("guides/shots/0016/DESIGN.md", links)).toBe(
      "https://github.com/21ar/open-ui/blob/main/guides/shots/0016/DESIGN.md",
    );
    expect(repoUrl("library/by-app/LG Electronics/motion/a/video.mp4", links)).toBe(
      "https://raw.githubusercontent.com/21ar/open-ui/main/library/by-app/LG%20Electronics/motion/a/video.mp4",
    );
    expect(repoUrl("library/by-app/X/snippets/1/source.swift", links)).toBe(
      "https://raw.githubusercontent.com/21ar/open-ui/main/library/by-app/X/snippets/1/source.swift",
    );
  });
});

describe("rewriteLinks", () => {
  const from = "guides/apps/bevel-a2a7fc6a/DESIGN.md";
  it("rewrites markdown links", () => {
    expect(rewriteLinks("see [Shots 0016](../../shots/0016/DESIGN.md).", from, links)).toBe(
      "see [Shots 0016](https://github.com/21ar/open-ui/blob/main/guides/shots/0016/DESIGN.md).",
    );
  });
  it("rewrites img src with spaces encoded", () => {
    const md = '<img src="../../../library/by-app/LG%20Electronics/x/image-0.png" width="82">';
    expect(rewriteLinks(md, from, links)).toBe(
      '<img src="https://raw.githubusercontent.com/21ar/open-ui/main/library/by-app/LG%20Electronics/x/image-0.png" width="82">',
    );
  });
  it("keeps anchors on rewritten pages", () => {
    expect(rewriteLinks("[Prompt](../../../browse/shots.md#entry-2202)", "guides/shots/2202/DESIGN.md", links)).toBe(
      "[Prompt](https://github.com/21ar/open-ui/blob/main/browse/shots.md#entry-2202)",
    );
  });
  it("leaves absolute links and anchors untouched", () => {
    const md = "[g](https://openui.example/) [m](#measurements)";
    expect(rewriteLinks(md, "AI.md", links)).toBe(md);
  });
});
