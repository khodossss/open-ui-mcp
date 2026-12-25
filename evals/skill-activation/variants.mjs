// Builds the skill texts the pilot used. Only the changed sentences are stored here; the rest comes from the commit the pilot started from.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const V = JSON.parse(fs.readFileSync(new URL("./variants.json", import.meta.url), "utf8"));
export function variantText(name) {
  const v = V.variants[name];
  if (!v) throw new Error(`Unknown skill text ${name}; use ${Object.keys(V.variants).join(", ")}`);
  // Needs that commit locally: in a shallow clone, run git fetch --unshallow first.
  const base = execFileSync("git", ["show", `${V.base.commit}:${V.base.path}`], { cwd: fileURLToPath(new URL(".", import.meta.url)), encoding: "utf8" });
  const text = base.replace(/^description: .*$/m, () => "description: " + v.description);
  return v.instruction ? text.replace(V.instructionAfter, (h) => h + v.instruction + "\n\n") : text;
}
