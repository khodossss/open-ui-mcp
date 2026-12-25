// Bundles the server and its npm dependencies into dist/, so `npx open-ui-mcp` installs one package of a few files.
// Unpacking ~95 dependency packages (3,600 files) took most of a first start. No Open UI content goes in here.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = path.join(root, "dist");
fs.rmSync(dist, { recursive: true, force: true });

const { metafile } = await build({
  absWorkingDir: root,
  // One output per source file, as tsc produced; code they share goes into chunk files next to them.
  entryPoints: fs.readdirSync(path.join(root, "src")).sort().map((f) => `src/${f}`),
  outdir: "dist",
  bundle: true,
  splitting: true,
  platform: "node",
  format: "esm",
  target: "node20",
  legalComments: "none", // full license texts are collected below
  metafile: true,
});

// The bundled packages' licenses require their notices to travel with the code.
const used = Object.values(metafile.outputs).flatMap((o) => Object.entries(o.inputs).filter(([, i]) => i.bytesInOutput > 0).map(([f]) => f));
const packages = new Set(used.map((f) => /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(f)?.[1]).filter(Boolean));
const notices = [...packages].sort().map((dir) => {
  const { name, version, license } = JSON.parse(fs.readFileSync(path.join(root, dir, "package.json"), "utf8"));
  const file = fs.readdirSync(path.join(root, dir)).find((f) => /^licen[cs]e/i.test(f));
  if (!file) throw new Error(`${name} is bundled but has no license file`);
  return `${name} ${version} (${license})\n\n${fs.readFileSync(path.join(root, dir, file), "utf8").trim()}\n`;
});
fs.writeFileSync(path.join(dist, "THIRD_PARTY_LICENSES"), notices.join(`\n${"-".repeat(72)}\n\n`));
console.log(`bundled ${packages.size} packages: ${[...packages].map((p) => p.replace(/^.*node_modules\//, "")).join(", ")}`);
