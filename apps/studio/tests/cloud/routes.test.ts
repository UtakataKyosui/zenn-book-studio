import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "vite-plus/test";
import { privateRoutes } from "../../src/cloud/api/routes.ts";

const routes = new URL("../../routes/", import.meta.url);

function routeFile(pathname: string) {
  for (const name of [pathname.slice(1) + ".ts", pathname.slice(1) + "/index.ts"]) {
    const file = new URL(name, routes);
    if (existsSync(file)) return readFileSync(file, "utf8");
  }
  return undefined;
}

test("表のすべてのエンドポイントに、同じメソッドを返す routes/ のファイルがある", () => {
  for (const key of Object.keys(privateRoutes)) {
    const [method, pathname] = key.split(" ");
    const source = routeFile(pathname);
    assert.ok(source, `${key} の routes/ のファイルがありません`);
    assert.match(source, new RegExp(`export const ${method} =`), `${key} を返していません`);
  }
});

test("routes/api/ のファイルが返すメソッドは、すべて表にある", () => {
  const listed = new Set(Object.keys(privateRoutes));
  for (const key of listed) {
    const [, pathname] = key.split(" ");
    const source = routeFile(pathname)!;
    for (const [, method] of source.matchAll(/export const (GET|PUT|POST|DELETE|PATCH) =/g)) {
      // The handler of `/api/writing-keys` answers every method itself.
      if (pathname === "/api/writing-keys") continue;
      assert.ok(listed.has(`${method} ${pathname}`), `${method} ${pathname} が表にありません`);
    }
  }
});
