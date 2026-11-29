import assert from "node:assert/strict";
import { afterEach, test, vi } from "vite-plus/test";
import { githubJson, githubErrorResponse } from "../../src/cloud/github-request.ts";

afterEach(() => vi.unstubAllGlobals());

for (const [status, headers, expected, message] of [
  [401, {}, 401, "再ログイン"],
  [403, {}, 403, "権限"],
  [403, { "X-RateLimit-Remaining": "0" }, 429, "利用制限"],
  [429, {}, 429, "利用制限"],
  [500, {}, 502, "GitHub API"],
] as const) {
  test(`GitHub ${status} を利用者が対処できるエラーに変換する (${expected})`, async () => {
    vi.stubGlobal("fetch", async () => new Response("secret upstream body", { status, headers }));
    const result = await githubJson("https://api.github.com/user/repos", {});
    assert.equal(result._tag, "Failure");
    if (result._tag !== "Failure") return;
    const error = githubErrorResponse(result.failure);
    assert.equal(error.status, expected);
    assert.ok(error.message.includes(message));
    assert.ok(!JSON.stringify(result.failure).includes("secret"));
  });
}

test("通信例外と不正なJSONを区別し、例外に含まれる秘密を保持しない", async () => {
  vi.stubGlobal("fetch", async () => {
    throw Error("secret token");
  });
  const network = await githubJson("https://api.github.com/user/repos", {});
  assert.equal(network._tag, "Failure");
  if (network._tag === "Failure") assert.equal(network.failure._tag, "GithubNetworkError");
  assert.ok(!JSON.stringify(network).includes("secret"));
  vi.stubGlobal("fetch", async () => new Response("not json"));
  const payload = await githubJson("https://api.github.com/user/repos", {});
  if (payload._tag === "Failure") assert.equal(payload.failure._tag, "GithubPayloadError");
  else assert.fail("invalid JSON must fail");
});

test("リダイレクト応答は追従せず失敗として扱う", async () => {
  vi.stubGlobal(
    "fetch",
    async () => new Response(null, { status: 301, headers: { Location: "https://example.com/" } }),
  );
  const result = await githubJson("https://api.github.com/user/repos", { redirect: "manual" });
  assert.equal(result._tag, "Failure");
  if (result._tag === "Failure") assert.equal(githubErrorResponse(result.failure).status, 502);
});
