// .ael/ に書いた境界と、コードの import を照らし合わせます。
//
// AEL_BASE があれば（CI の PR）、そのブランチと比べます。`.ael/` の変更は PR のレビューで
// 人が確かめるので、そのときだけ受け入れます。手元では、変更があると終了コード 3 で止まります。
import { run } from "./tools.mjs";

const args = ["--no-daemon", "check", "--strict"];
if (process.env.AEL_BASE) args.push("--allow-spec-edit", "--base", process.env.AEL_BASE);
else delete process.env.AEL_BASE;
process.exit(await run("ael", args));
