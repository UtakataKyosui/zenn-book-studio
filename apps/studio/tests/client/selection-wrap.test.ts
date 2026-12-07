import { expect, test } from "vite-plus/test";
import { wrapMarkFor, wrapSelection } from "../../src/client/lib/selection-wrap.ts";

const press = (key: string, extra: Partial<Parameters<typeof wrapMarkFor>[0]> = {}) =>
  wrapMarkFor({
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    ...extra,
  });

test("* と ` だけが囲む文字になる", () => {
  expect(press("*")).toBe("*");
  expect(press("`")).toBe("`");
  expect(press("a")).toBeNull();
  expect(press("_")).toBeNull();
});

test("修飾キーを押しているときは囲まない", () => {
  expect(press("*", { ctrlKey: true })).toBeNull();
  expect(press("`", { metaKey: true })).toBeNull();
  expect(press("*", { altKey: true })).toBeNull();
});

test("IME の変換中は囲まない", () => {
  expect(press("*", { isComposing: true })).toBeNull();
  expect(press("*", { keyCode: 229 })).toBeNull();
});

test("選択した文字の両端に同じ文字を付け、中身を選択したままにする", () => {
  expect(wrapSelection("本文", "*")).toEqual({ text: "*本文*", selectStart: 1, selectEnd: 3 });
  expect(wrapSelection("code", "`")).toEqual({ text: "`code`", selectStart: 1, selectEnd: 5 });
});
