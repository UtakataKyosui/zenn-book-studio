import { beforeEach, expect, test } from "vite-plus/test";
import {
  cachedLibrary,
  cachedSession,
  clearOfflineCache,
  libraryScope,
  storeLibrary,
  storeSession,
} from "../../src/client/lib/offline-cache.ts";

let data: Map<string, string>;

beforeEach(() => {
  data = new Map();
  globalThis.localStorage = {
    get length() {
      return data.size;
    },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    clear: () => data.clear(),
  } as Storage;
});

const session = {
  online: true,
  login: "author",
  repo: "author/manuscripts",
  branch: "main",
};
const library = {
  files: ["articles/a.md"],
  articleTitles: { "articles/a.md": "A" },
  lint: { markdownlint: false, textlint: false },
  zenn: "",
  online: true,
  pdf: true,
};

test("前回のセッションと原稿一覧を次の表示のために残す", () => {
  expect(cachedSession()).toBeUndefined();
  storeSession(session);
  expect(cachedSession()).toEqual(session);

  const scope = libraryScope(session);
  expect(scope).toBe("online:author/manuscripts:main");
  expect(cachedLibrary(scope)).toBeUndefined();
  storeLibrary(scope, library);
  expect(cachedLibrary(scope)).toMatchObject(library);
  // Another branch is another library.
  expect(cachedLibrary(libraryScope({ ...session, branch: "draft" }))).toBeUndefined();
});

test("リポジトリを開いていなければ一覧を残さない", () => {
  expect(libraryScope(null)).toBeNull();
  expect(libraryScope({ ...session, repo: null })).toBeNull();
  storeLibrary(null, library);
  expect(data.size).toBe(0);
});

test("残すのは最後に開いたリポジトリの一覧だけで、ログアウトすると消す", () => {
  const main = libraryScope(session);
  const draft = libraryScope({ ...session, branch: "draft" });
  storeLibrary(main, library);
  storeLibrary(draft, library);
  expect(cachedLibrary(main)).toBeUndefined();
  expect(cachedLibrary(draft)).toBeDefined();

  storeSession({ ...session, login: null, repo: null, branch: null });
  expect(cachedLibrary(draft)).toBeUndefined();

  storeSession(session);
  storeLibrary(draft, library);
  clearOfflineCache();
  expect(data.size).toBe(0);
});

test("形の合わない古い記録は使わずに消す", () => {
  const scope = libraryScope(session);
  storeLibrary(scope, library);
  const [key] = [...data.keys()].filter((key) => key.includes("library"));
  data.set(key!, JSON.stringify({ files: "broken" }));
  expect(cachedLibrary(scope)).toBeUndefined();
  expect(data.has(key!)).toBe(false);
  data.set(key!, "{");
  expect(cachedLibrary(scope)).toBeUndefined();
});

test("保存できないブラウザでも例外を出さない", () => {
  globalThis.localStorage = {
    get length() {
      throw Error("blocked");
    },
    getItem: () => {
      throw Error("blocked");
    },
    setItem: () => {
      throw Error("blocked");
    },
  } as unknown as Storage;
  expect(() => storeSession(session)).not.toThrow();
  expect(() => storeLibrary("online:a:b", library)).not.toThrow();
  expect(cachedSession()).toBeUndefined();
});
