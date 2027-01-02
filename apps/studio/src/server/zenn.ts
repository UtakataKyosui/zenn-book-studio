import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);

/** Starts the official zenn-cli preview for the manuscript directory. */
export function startZennPreview(root: string, host: string, port: number) {
  const cli = join(dirname(require.resolve("zenn-cli/package.json")), "dist/server/zenn.js");
  return spawn(process.execPath, [cli, "preview", "--port", String(port), "--host", host], {
    cwd: root,
    // The preview reads no input. On Windows a child that shares a pipe its parent is reading hangs
    // at startup, and the desktop app's server reads stdin to learn when the app is gone.
    stdio: ["ignore", "inherit", "inherit"],
  });
}

/** Reuses the preview port while switching only the manuscript working directory. */
export async function stopZennPreview(child: ReturnType<typeof startZennPreview>) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.kill();
  });
}
