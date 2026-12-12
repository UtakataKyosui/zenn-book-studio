import assert from "node:assert/strict";
import { afterEach, test, vi } from "vite-plus/test";
import { githubErrorResponse, githubJson, githubRaw } from "../src/index.ts";

afterEach(() => vi.unstubAllGlobals());

for (const [status, headers, expected] of [
  [401, {}, 401],
  [403, {}, 403],
  [403, { "X-RateLimit-Remaining": "0" }, 429],
  [429, {}, 429],
  [404, {}, 404],
  [422, {}, 409],
  [500, {}, 502],
] as const) {
  test(`GitHub ${status} maps to ${expected} and keeps no upstream body`, async () => {
    vi.stubGlobal("fetch", async () => new Response("secret upstream body", { status, headers }));
    const result = await githubJson("https://api.github.com/user", {});
    assert.equal(result._tag, "Failure");
    if (result._tag !== "Failure") return;
    assert.equal(githubErrorResponse(result.failure).status, expected);
    assert.ok(!JSON.stringify(result.failure).includes("secret"));
  });
}

test("a thrown fetch and invalid JSON are told apart and keep no secrets", async () => {
  vi.stubGlobal("fetch", async () => {
    throw Error("secret token");
  });
  const network = await githubJson("https://api.github.com/user", {});
  assert.ok(network._tag === "Failure" && network.failure._tag === "GithubNetworkError");
  assert.ok(!JSON.stringify(network).includes("secret"));
  vi.stubGlobal("fetch", async () => new Response("not json"));
  const payload = await githubJson("https://api.github.com/user", {});
  assert.ok(payload._tag === "Failure" && payload.failure._tag === "GithubPayloadError");
});

test("a redirect is a failure, and raw blobs keep their bytes", async () => {
  vi.stubGlobal("fetch", async () => new Response(null, { status: 301 }));
  assert.equal((await githubJson("https://api.github.com/user", {}))._tag, "Failure");
  const bytes = new Uint8Array([0, 0xff, 0x89, 0xe3, 0x81, 0x82]);
  vi.stubGlobal("fetch", async () => new Response(bytes));
  const raw = await githubRaw("https://api.github.com/repos/a/b/git/blobs/s", {});
  assert.ok(raw._tag === "Success");
  if (raw._tag === "Success") assert.deepEqual([...raw.success], [...bytes]);
});
