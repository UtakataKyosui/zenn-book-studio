import type { Readable } from "node:stream";

/**
 * How the desktop app (apps/desktop) starts this server. Every option stays off unless
 * the app asks for it, so the command line keeps its behaviour.
 */
export function desktopOptions(env: NodeJS.ProcessEnv) {
  return {
    /** The app holds our stdin open, serves no Service Worker and hides the MCP command. */
    desktop: env.STUDIO_DESKTOP === "1",
    /** Bundled fonts, searched in addition to the system fonts. */
    fontPaths: env.STUDIO_FONT_DIR ? [env.STUDIO_FONT_DIR] : [],
  };
}

/**
 * Calls `stop` once the app is gone. The OS closes the pipe even when the app is killed,
 * which is why this does not rely on a signal or a message from it.
 */
export function stopWithParent(stdin: Readable, stop: () => void) {
  stdin.once("end", stop);
  stdin.once("error", stop);
  stdin.resume();
}
