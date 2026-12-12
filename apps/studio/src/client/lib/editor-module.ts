type EditorModule = typeof import("../components/vditor-editor");

let loading: Promise<EditorModule> | undefined;

/**
 * Loads the WYSIWYG editor chunk (Vditor and its CSS) once. The dashboard does not need it, so
 * it stays out of the main bundle. Calling this early only starts the download; a failed import
 * is forgotten so that a later call tries again.
 */
export function loadEditorModule(): Promise<EditorModule> {
  loading ??= import("../components/vditor-editor").catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

/** Starts loading the editor chunk without waiting for it. */
export function preloadEditorModule() {
  loadEditorModule().catch(() => {
    /* The editor reports the failure when it mounts. */
  });
}

/** Runs `task` when the browser is idle, or after a short delay where idle callbacks are missing. */
export function whenIdle(task: () => void, timeout = 2000): () => void {
  if (typeof requestIdleCallback === "function") {
    const handle = requestIdleCallback(task, { timeout });
    return () => cancelIdleCallback(handle);
  }
  const handle = setTimeout(task, 200);
  return () => clearTimeout(handle);
}
