import assert from "node:assert/strict";
import { afterEach, test, vi } from "vite-plus/test";
import {
  githubGraphql,
  githubJson,
  githubErrorResponse,
  githubRaw,
} from "../../src/cloud/github-request.ts";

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

test("生のメディアタイプで受け取った blob は、base64 を経ずにそのままのバイト列になる", async () => {
  const bytes = new Uint8Array([0, 0xff, 0x89, 0x50, 0x4e, 0x47, 0xe3, 0x81, 0x82]);
  vi.stubGlobal("fetch", async () => new Response(bytes));
  const result = await githubRaw("https://api.github.com/repos/a/b/git/blobs/sha", {});
  assert.equal(result._tag, "Success");
  if (result._tag === "Success") assert.deepEqual([...result.success], [...bytes]);

  vi.stubGlobal("fetch", async () => new Response("secret upstream body", { status: 404 }));
  const missing = await githubRaw("https://api.github.com/repos/a/b/git/blobs/sha", {});
  assert.equal(missing._tag, "Failure");
  if (missing._tag === "Failure") assert.equal(githubErrorResponse(missing.failure).status, 404);
  assert.ok(!JSON.stringify(missing).includes("secret"));
});

test("GraphQL は部分的な data もそのまま返し、data でない応答と HTTP エラーは失敗にする", async () => {
  const requests: { url: string; init: RequestInit }[] = [];
  const answer = (response: () => Response) =>
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      requests.push({ url, init });
      return response();
    });
  answer(() =>
    Response.json({ data: { repository: { f0: null } }, errors: [{ type: "NOT_FOUND" }] }),
  );
  const partial = await githubGraphql({ method: "POST", body: "{}" });
  assert.equal(partial._tag, "Success");
  if (partial._tag === "Success") assert.deepEqual(partial.success, { repository: { f0: null } });
  assert.equal(requests[0]!.url, "https://api.github.com/graphql");
  assert.ok(requests[0]!.init.signal instanceof AbortSignal);

  answer(() => Response.json({ errors: [{ message: "secret" }] }));
  const empty = await githubGraphql({});
  assert.equal(empty._tag === "Success" && empty.success, null);

  for (const body of ["[1]", '{"data": "x"}', "null"]) {
    answer(() => new Response(body));
    const result = await githubGraphql({});
    if (result._tag === "Failure") assert.equal(result.failure._tag, "GithubPayloadError", body);
    else assert.fail(body);
  }
  answer(() => new Response("secret upstream body", { status: 401 }));
  const unauthorized = await githubGraphql({});
  if (unauthorized._tag === "Failure")
    assert.equal(githubErrorResponse(unauthorized.failure).status, 401);
  else assert.fail("401 must fail");
});
