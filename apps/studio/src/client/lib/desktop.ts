/**
 * The desktop app (apps/desktop) opens this same client in its window. It is recognised by the
 * IPC function Tauri injects; in a browser every function here does nothing.
 */
type Invoke = (
  command: string,
  payload?: Record<string, unknown> | Uint8Array,
  options?: { headers: Record<string, string> },
) => Promise<unknown>;

const invoke = () =>
  (window as { __TAURI_INTERNALS__?: { invoke: Invoke } }).__TAURI_INTERNALS__?.invoke;

export const isDesktop = () => typeof window !== "undefined" && invoke() !== undefined;

/** Whether an iframe can show a PDF. Only the desktop's web views may lack a viewer. */
export const canShowPdf = () => !isDesktop() || navigator.pdfViewerEnabled;

/**
 * Answers the app when it is about to close the window or switch folders. A page that answers
 * "saved" stops taking input at once, so nothing typed between the answer and the end is lost.
 * Returns the cleanup; `leaving` tells the beforeunload guard that the writer already agreed.
 */
export function answerUnsavedChecks(unsaved: () => boolean) {
  let leaving = false;
  const send = invoke();
  const controller = new AbortController();
  if (send) {
    const { signal } = controller;
    const listen = (name: string, handle: (event: Event) => void) =>
      window.addEventListener(name, handle, { signal });
    listen("studio-desktop-check", (event) => {
      const answer = unsaved();
      document.documentElement.inert = !answer;
      void send("answer_unsaved", { id: (event as CustomEvent<number>).detail, unsaved: answer });
    });
    listen("studio-desktop-resume", () => {
      document.documentElement.inert = false;
    });
    listen("studio-desktop-leave", () => {
      leaving = true;
    });
  }
  return { leaving: () => leaving, stop: () => controller.abort() };
}

async function sendPdf(command: "save_pdf" | "open_pdf", url: string, name: string) {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  return invoke()?.(command, bytes, { headers: { "x-file-name": encodeURIComponent(name) } });
}

/** Asks where to save the PDF. Resolves to false when the writer cancels. */
export const savePdf = async (url: string, name: string) =>
  (await sendPdf("save_pdf", url, name)) === true;

/** Opens the PDF in the system's default application. */
export const openPdf = (url: string, name: string) => sendPdf("open_pdf", url, name);
