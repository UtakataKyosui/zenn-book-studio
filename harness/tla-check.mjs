// specs/tla/ のモデルのうち、設定（.cfg）があるものを全部 sTLA+ で調べます。
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensure, root } from "./tools.mjs";

// 性質の違反を見つけたときの終了コードです（TLC と同じ）。
const SAFETY_VIOLATION = 12;
const stla = await ensure("stla");

function check(dir, model, stdio, config = `${model}.cfg`) {
  const states = mkdtempSync(join(tmpdir(), "stla-"));
  try {
    const args = ["tlc", "-metadir", states, "-noGenerateSpecTE", "-config", config, model];
    const { status, error } = spawnSync(stla, args, { cwd: dir, stdio });
    if (error) throw error;
    return status;
  } finally {
    rmSync(states, { recursive: true, force: true });
  }
}

// わざと壊したモデルで違反を見つけられなければ、ほかの合格も信用できません。
const canary = check(join(root, "harness", "canary"), "Canary", "ignore");
if (canary !== SAFETY_VIOLATION) {
  console.error(`sTLA+ が、壊したモデルの違反を見つけませんでした（終了コード ${canary}）`);
  process.exit(1);
}

const dir = join(root, "specs", "tla");
const models = readdirSync(dir)
  .filter((file) => file.endsWith(".cfg"))
  .map((file) => file.slice(0, -".cfg".length));
if (models.length === 0) console.log("specs/tla/ に調べるモデルはまだありません");

const failed = [];
for (const model of models) {
  console.log(`\n== ${model}`);
  if (check(dir, model, "inherit") !== 0) failed.push(model);
  // 守りを 1 つ外した設定では、性質が破れるはずです。破れなければ、性質が何も守っていません。
  const mutants = `${model}.mutants`;
  if (!existsSync(join(dir, mutants))) continue;
  for (const file of readdirSync(join(dir, mutants))) {
    const caught = check(dir, model, "ignore", join(mutants, file)) === SAFETY_VIOLATION;
    console.log(`${caught ? "ok" : "NG"} 変異 ${file}`);
    if (!caught) failed.push(`${model}（変異 ${file} を見逃しました）`);
  }
}
if (failed.length > 0) {
  console.error(`\n性質が破れたか、モデルを読めませんでした: ${failed.join("、")}`);
  process.exit(1);
}
