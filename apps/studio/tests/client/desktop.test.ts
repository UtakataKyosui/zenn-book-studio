import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { PdfFrame } from "../../src/client/components/pdf-frame.tsx";
import {
  answerUnsavedChecks,
  canShowPdf,
  isDesktop,
  openPdf,
  savePdf,
} from "../../src/client/lib/desktop.ts";

/** Stands in for a browser page, or for the app's window when `invoke` is given. */
function openPage(invoke?: (...args: unknown[]) => Promise<unknown>, pdfViewerEnabled = true) {
  const page = Object.assign(new EventTarget(), invoke && { __TAURI_INTERNALS__: { invoke } });
  const root = { inert: false };
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", { documentElement: root });
  vi.stubGlobal("navigator", { pdfViewerEnabled });
  return { page, root };
}
const check = (id: number) => Object.assign(new Event("studio-desktop-check"), { detail: id });
const pdf = "data:application/pdf;base64,JVBERi0=";
const frame = () =>
  renderToStaticMarkup(
    createElement(PdfFrame, { id: "p", title: "本文PDF", url: pdf, name: "a.pdf", className: "" }),
  );

afterEach(() => vi.unstubAllGlobals());

test("ブラウザーでは、合図に答えず、何も呼ばない", async () => {
  const { page, root } = openPage(undefined, false);
  const unsaved = vi.fn(() => false);
  const answers = answerUnsavedChecks(unsaved);
  page.dispatchEvent(check(1));
  page.dispatchEvent(new Event("studio-desktop-leave"));

  expect(isDesktop()).toBe(false);
  expect(unsaved).not.toHaveBeenCalled();
  expect(root.inert).toBe(false);
  expect(answers.leaving()).toBe(false);
  expect(await savePdf(pdf, "a.pdf")).toBe(false);
  // PDF を表示できないブラウザーでも、これまでと同じ表示のままにします。
  expect(canShowPdf()).toBe(true);
  expect(frame()).toContain("<iframe");
});

test("未保存なら入力を続けられ、保存済みなら答えると同時に入力を止める", () => {
  const invoke = vi.fn(async () => undefined);
  const { page, root } = openPage(invoke);
  let dirty = true;
  const answers = answerUnsavedChecks(() => dirty);

  page.dispatchEvent(check(1));
  expect(invoke).toHaveBeenLastCalledWith("answer_unsaved", { id: 1, unsaved: true });
  expect(root.inert).toBe(false);

  dirty = false;
  page.dispatchEvent(check(2));
  expect(invoke).toHaveBeenLastCalledWith("answer_unsaved", { id: 2, unsaved: false });
  expect(root.inert).toBe(true);
  page.dispatchEvent(new Event("studio-desktop-resume"));
  expect(root.inert).toBe(false);

  page.dispatchEvent(new Event("studio-desktop-leave"));
  expect(answers.leaving()).toBe(true);
  answers.stop();
  page.dispatchEvent(check(3));
  expect(invoke).toHaveBeenCalledTimes(2);
});

test("アプリでは、PDF の中身と名前を渡す", async () => {
  const invoke = vi.fn(async (command: unknown) => command === "save_pdf");
  openPage(invoke);
  expect(await savePdf(pdf, "本.pdf")).toBe(true);
  await openPdf(pdf, "a.pdf");
  expect(invoke.mock.calls).toEqual([
    [
      "save_pdf",
      new TextEncoder().encode("%PDF-"),
      { headers: { "x-file-name": "%E6%9C%AC.pdf" } },
    ],
    ["open_pdf", new TextEncoder().encode("%PDF-"), { headers: { "x-file-name": "a.pdf" } }],
  ]);
});

test("PDF を表示できるときだけ、画面の中に表示する", () => {
  openPage(async () => undefined, true);
  expect(frame()).toContain("<iframe");
  openPage(async () => undefined, false);
  expect(frame()).not.toContain("<iframe");
  expect(frame()).toContain("既定のアプリで開く");
});
