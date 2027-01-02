// 画面が頼りにしている React の動きを、react-tla のモデルで調べます。
// 各モデルには、わざと壊した変種が付いていて、それを見つけられないと失敗します。
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const reactTla = fileURLToPath(new URL("node_modules/.bin/react-tla", import.meta.url));
const version = (from) =>
  createRequire(new URL(from, import.meta.url))("react/package.json").version;

// モデルは特定の版の React について書かれているので、画面が別の版を使うと根拠になりません。
const checked = version("./package.json");
const used = version("../apps/studio/package.json");
if (checked !== used) {
  console.error(
    `react-tla が調べる React は ${checked}、画面の React は ${used} です。版をそろえてください`,
  );
  process.exit(1);
}

const models = JSON.parse(readFileSync(new URL("react-models.json", import.meta.url), "utf8"));
const failed = [];
for (const [model, reason] of Object.entries(models)) {
  console.log(`\n== ${model}（${reason}）`);
  const { status, error } = spawnSync(reactTla, ["check", "--only", model], {
    cwd: here,
    stdio: "inherit",
  });
  if (error) throw error;
  if (status !== 0) failed.push(model);
}
if (failed.length > 0) {
  console.error(`\n失敗したモデル: ${failed.join("、")}`);
  process.exit(1);
}
