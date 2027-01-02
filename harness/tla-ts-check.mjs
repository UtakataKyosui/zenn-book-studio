// specs/tla/ の *.tla.ts を、TLA-ts で全部調べます。
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, basename, join } from "node:path";
import { fileURLToPath } from "node:url";

// 性質の違反を見つけたときの終了コードです（TLC と同じ）。
const SAFETY_VIOLATION = 12;
const here = fileURLToPath(new URL(".", import.meta.url));

function check(file, stdio) {
  const tla = join(here, "node_modules", ".bin", "tla");
  const { status, error } = spawnSync(tla, [basename(file)], { cwd: dirname(file), stdio });
  if (error) throw error;
  return status;
}

// わざと壊したモデルで違反を見つけられなければ、ほかの合格も信用できません。
const canary = check(join(here, "canary", "counter.tla.ts"), "ignore");
if (canary !== SAFETY_VIOLATION) {
  console.error(`TLA-ts が、壊したモデルの違反を見つけませんでした（終了コード ${canary}）`);
  process.exit(1);
}

const dir = join(here, "..", "specs", "tla");
const models = existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith(".tla.ts")) : [];
if (models.length === 0) console.log("specs/tla/ に調べる *.tla.ts はまだありません");

const failed = [];
for (const model of models) {
  console.log(`\n== ${model}`);
  if (check(join(dir, model), "inherit") !== 0) failed.push(model);
}
if (failed.length > 0) {
  console.error(`\n性質が破れたか、モデルを読めませんでした: ${failed.join("、")}`);
  process.exit(1);
}
