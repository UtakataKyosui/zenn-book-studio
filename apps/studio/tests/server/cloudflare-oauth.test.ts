import { onTestFinished, test, vi } from "vite-plus/test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCloudflareOAuth,
  loginRequiredMessage,
  pkceChallenge,
  safeReturnTo,
} from "../../src/server/cloudflare-oauth.ts";

const redirectUri = "http://127.0.0.1:4310/callback";
const accountA = "0123456789abcdef0123456789abcdef";
const accountB = "fedcba9876543210fedcba9876543210";

interface Upstream {
  token?: (form: URLSearchParams) => Response | Promise<Response>;
  accounts?: () => Response | Promise<Response>;
}

function setup(
  upstream: Upstream = {},
  options: { sessionOnly?: boolean; clientId?: string } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "studio-cf-oauth-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const storePath = join(dir, "config", "cloudflare.json");
  const clock = { time: 1_000_000 };
  let count = 0;
  const calls: { url: string; form: URLSearchParams; headers: Headers }[] = [];
  // The module only sends a URL string, and form bodies as URLSearchParams.
  const fetchMock = vi.fn(
    async (url: string, init?: { headers?: Record<string, string>; body?: URLSearchParams }) => {
      const form = init?.body ?? new URLSearchParams();
      calls.push({ url, form, headers: new Headers(init?.headers) });
      if (url.endsWith("/oauth2/token")) {
        if (upstream.token) return upstream.token(form);
        count++;
        return Response.json({
          access_token: "access-" + count,
          refresh_token: "refresh-" + count,
          expires_in: 3599,
        });
      }
      if (url.endsWith("/oauth2/revoke")) return new Response("{}");
      if (url.startsWith("https://api.cloudflare.com/client/v4/accounts"))
        return (
          upstream.accounts?.() ??
          Response.json({ success: true, result: [{ id: accountA, name: "Personal" }] })
        );
      throw Error("unexpected request " + url);
    },
  );
  const create = (extra: { clientId?: string; sessionOnly?: boolean } = {}) =>
    createCloudflareOAuth({
      clientId: "test-client",
      storePath,
      fetch: fetchMock as unknown as typeof fetch,
      now: () => clock.time,
      ...options,
      ...extra,
    });
  const tokenCalls = () => calls.filter(({ url }) => url.endsWith("/oauth2/token"));
  return { oauth: create(), create, storePath, clock, calls, tokenCalls, fetchMock };
}

/** Starts a sign-in and returns the `state` the authorization URL carries. */
function begin(oauth: ReturnType<typeof setup>["oauth"], returnTo?: string) {
  const url = new URL(oauth.start(redirectUri, returnTo));
  return { url, state: url.searchParams.get("state")! };
}

test("PKCE の challenge は RFC 7636 付録 B の例と一致する", () => {
  assert.equal(
    pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
});

test("認可 URL は PKCE S256・必要なスコープ・実際のリダイレクト先を持ち、secret を含まない", async () => {
  const { oauth, tokenCalls } = setup();
  const { url, state } = begin(oauth);
  assert.equal(url.origin + url.pathname, "https://dash.cloudflare.com/oauth2/auth");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("client_id"), "test-client");
  assert.equal(url.searchParams.get("redirect_uri"), redirectUri);
  assert.equal(url.searchParams.get("scope"), "ai.read account-settings.read offline_access");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.match(url.searchParams.get("code_challenge")!, /^[A-Za-z0-9_-]{43}$/);
  assert.match(state, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(url.searchParams.has("client_secret"), false);
  await oauth.callback({ code: "code", state });
  const form = tokenCalls()[0].form;
  assert.equal(pkceChallenge(form.get("code_verifier")!), url.searchParams.get("code_challenge"));
  assert.equal(form.get("redirect_uri"), redirectUri);
  assert.equal(form.get("client_id"), "test-client");
  assert.equal(form.has("client_secret"), false);
});

test("クライアント ID がなければログインできず、保存済みの資格情報も使わない", async () => {
  const { oauth, create, storePath } = setup();
  const { state } = begin(oauth);
  await oauth.callback({ code: "code", state });
  const unconfigured = create({ clientId: "" });
  assert.equal(unconfigured.configured, false);
  assert.equal(unconfigured.signedIn, false);
  assert.deepEqual(unconfigured.status(), {
    configured: false,
    signedIn: false,
    sessionOnly: false,
  });
  assert.throws(() => unconfigured.start(redirectUri), /ZENN_STUDIO_CF_CLIENT_ID/);
  await assert.rejects(unconfigured.accessToken(), { status: 401 });
  await unconfigured.logout();
  assert.ok(existsSync(storePath));
});

test("state は 1 回だけ使え、不明・期限切れ・再利用を拒否する", async () => {
  const { oauth, clock, tokenCalls } = setup();
  await assert.rejects(oauth.callback({ code: "code", state: "unknown" }), /無効か、期限切れ/);
  await assert.rejects(oauth.callback({ code: "code" }), /無効か、期限切れ/);
  const first = begin(oauth);
  assert.equal(await oauth.callback({ code: "code", state: first.state }), "/");
  await assert.rejects(oauth.callback({ code: "code", state: first.state }), /無効か、期限切れ/);
  const expired = begin(oauth);
  clock.time += 10 * 60_000;
  await assert.rejects(oauth.callback({ code: "code", state: expired.state }), /無効か、期限切れ/);
  assert.equal(tokenCalls().length, 1);
});

test("認可の拒否や失敗では state を使い切り、トークン交換をしない", async () => {
  const { oauth, tokenCalls } = setup();
  const denied = begin(oauth);
  await assert.rejects(
    oauth.callback({ error: "access_denied", state: denied.state }),
    /許可されませんでした/,
  );
  await assert.rejects(oauth.callback({ code: "code", state: denied.state }), /無効か、期限切れ/);
  const failed = begin(oauth);
  await assert.rejects(oauth.callback({ error: "server_error", state: failed.state }), /失敗/);
  assert.equal(tokenCalls().length, 0);
  assert.equal(oauth.signedIn, false);
});

test("戻り先は同じオリジンのパスだけを受け付ける", async () => {
  for (const value of ["//evil.example", "https://evil.example/", "/\\evil", "/a\nb", "x", 1, ""]) {
    assert.equal(safeReturnTo(value), "/");
  }
  assert.equal(safeReturnTo("/books?x=1#a"), "/books?x=1#a");
  const { oauth } = setup();
  const { state } = begin(oauth, "//evil.example");
  assert.equal(await oauth.callback({ code: "code", state }), "/");
  const next = begin(oauth, "/?book=demo");
  assert.equal(await oauth.callback({ code: "code", state: next.state }), "/?book=demo");
});

test("コールバックでトークンを交換し、アカウント ID を取得して、更新用トークンだけを 0600 で保存する", async () => {
  const { oauth, storePath, calls } = setup();
  const { state } = begin(oauth);
  await oauth.callback({ code: "auth-code", state });
  assert.deepEqual(oauth.status(), {
    configured: true,
    signedIn: true,
    accountId: accountA,
    sessionOnly: false,
  });
  const accounts = calls.find(({ url }) => url.includes("/client/v4/accounts"))!;
  assert.equal(accounts.headers.get("authorization"), "Bearer access-1");
  const saved = JSON.parse(readFileSync(storePath, "utf8"));
  assert.deepEqual(saved, {
    version: 1,
    clientId: "test-client",
    refreshToken: "refresh-1",
    accountId: accountA,
  });
  assert.equal(statSync(storePath).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(oauth.status()).includes("access-1"));
  assert.ok(!readFileSync(storePath, "utf8").includes("access-1"));
});

test("保存済みのファイルが緩い権限でも、保存し直すと 0600 になる", async () => {
  const { oauth, storePath } = setup();
  await oauth.callback({ code: "code", state: begin(oauth).state });
  chmodSync(storePath, 0o644);
  await oauth.callback({ code: "code", state: begin(oauth).state });
  assert.equal(statSync(storePath).mode & 0o777, 0o600);
});

test("/accounts が 0 件のときは権限不足の可能性を示し、ログインも保存もしない", async () => {
  const { oauth, storePath, calls } = setup({
    accounts: () => Response.json({ success: true, result: [] }),
  });
  const { state } = begin(oauth);
  const error = await oauth.callback({ code: "code", state }).catch((reason) => reason);
  assert.match(error.message, /権限が足りない可能性/);
  assert.match(error.message, /やり直してください/);
  assert.doesNotMatch(error.message, /アカウントがありません|アカウントなし/);
  assert.equal(oauth.signedIn, false);
  assert.equal(existsSync(storePath), false);
  assert.ok(calls.some(({ url }) => url.endsWith("/oauth2/revoke")));
});

test("アカウントが複数あるときは選ぶまでログインにならず、選んだ後に保存する", async () => {
  const { oauth, storePath } = setup({
    accounts: () =>
      Response.json({
        success: true,
        result: [
          { id: accountA, name: "A" },
          { id: accountB, name: "B" },
          { id: "not-an-id", name: "ignored" },
        ],
      }),
  });
  const { state } = begin(oauth);
  await oauth.callback({ code: "code", state });
  assert.deepEqual(oauth.status().accounts, [
    { id: accountA, name: "A" },
    { id: accountB, name: "B" },
  ]);
  assert.equal(oauth.signedIn, false);
  assert.equal(existsSync(storePath), false);
  assert.throws(() => oauth.selectAccount("0".repeat(32)), /選べるアカウントではありません/);
  oauth.selectAccount(accountB);
  assert.equal(oauth.accountId, accountB);
  assert.equal(oauth.status().accounts, undefined);
  assert.equal(JSON.parse(readFileSync(storePath, "utf8")).accountId, accountB);
  assert.throws(() => oauth.selectAccount(accountB), /選べるアカウントではありません/);
});

test("期限の 60 秒前までは同じトークンを返し、それ以降は更新して回転した更新用トークンを保存する", async () => {
  const { oauth, storePath, clock, tokenCalls } = setup();
  const { state } = begin(oauth);
  await oauth.callback({ code: "code", state });
  clock.time += 3599_000 - 61_000;
  assert.equal(await oauth.accessToken(), "access-1");
  assert.equal(tokenCalls().length, 1);
  clock.time += 2_000;
  assert.equal(await oauth.accessToken(), "access-2");
  const form = tokenCalls()[1].form;
  assert.equal(form.get("grant_type"), "refresh_token");
  assert.equal(form.get("refresh_token"), "refresh-1");
  assert.equal(form.get("client_id"), "test-client");
  assert.equal(JSON.parse(readFileSync(storePath, "utf8")).refreshToken, "refresh-2");
  clock.time += 3599_000;
  await oauth.accessToken();
  assert.equal(tokenCalls()[2].form.get("refresh_token"), "refresh-2");
});

test("同時に呼んでも更新は 1 回にまとまる", async () => {
  const { oauth, clock, tokenCalls } = setup();
  const { state } = begin(oauth);
  await oauth.callback({ code: "code", state });
  clock.time += 3599_000;
  const tokens = await Promise.all(Array.from({ length: 5 }, () => oauth.accessToken()));
  assert.deepEqual(new Set(tokens), new Set(["access-2"]));
  assert.equal(tokenCalls().length, 2);
});

test("拒否されたトークンがすでに更新済みなら、更新を重ねない", async () => {
  const { oauth, clock, tokenCalls } = setup();
  const { state } = begin(oauth);
  await oauth.callback({ code: "code", state });
  clock.time += 3599_000;
  await oauth.accessToken();
  assert.equal(await oauth.refresh("access-1"), "access-2");
  assert.equal(tokenCalls().length, 2);
  assert.equal(await oauth.refresh("access-2"), "access-3");
});

test("更新用トークンを保存できないときは、メモリの更新用トークンを差し替えない", async () => {
  const { oauth, storePath, clock, tokenCalls } = setup();
  const { state } = begin(oauth);
  await oauth.callback({ code: "code", state });
  // A directory in place of the file makes the rename fail.
  rmSync(storePath);
  mkdirSync(storePath);
  clock.time += 3599_000;
  await assert.rejects(oauth.accessToken(), /保存できませんでした/);
  rmSync(storePath, { recursive: true });
  await oauth.accessToken();
  assert.equal(tokenCalls()[1].form.get("refresh_token"), "refresh-1");
  assert.equal(tokenCalls()[2].form.get("refresh_token"), "refresh-1");
});

test("更新用トークンが無効になったらログインを破棄して、ログインし直しを促す", async () => {
  let reject = false;
  const { oauth, storePath, clock } = setup({
    token: (form) =>
      reject && form.get("grant_type") === "refresh_token"
        ? Response.json({ error: "invalid_grant" }, { status: 400 })
        : Response.json({ access_token: "a", refresh_token: "r", expires_in: 3599 }),
  });
  const { state } = begin(oauth);
  await oauth.callback({ code: "code", state });
  reject = true;
  clock.time += 3599_000;
  const error = await oauth.accessToken().catch((reason) => reason);
  assert.equal(error.status, 401);
  assert.equal(error.message, loginRequiredMessage);
  assert.equal(oauth.signedIn, false);
  assert.equal(existsSync(storePath), false);
});

test("通信の失敗ではログインを残し、トークンの応答本文をメッセージに含めない", async () => {
  let failing = false;
  const { oauth, clock } = setup({
    token: () =>
      failing
        ? new Response('{"error":"temporarily_unavailable","secret":"leaked-value"}', {
            status: 503,
          })
        : Response.json({ access_token: "a", refresh_token: "r", expires_in: 3599 }),
  });
  const { state } = begin(oauth);
  await oauth.callback({ code: "code", state });
  failing = true;
  clock.time += 3599_000;
  const error = await oauth.accessToken().catch((reason) => reason);
  assert.equal(error.status, 502);
  assert.doesNotMatch(error.message, /leaked-value|temporarily_unavailable/);
  assert.equal(oauth.signedIn, true);
});

test("再起動しても保存済みのログインで更新できる。別のクライアントの保存は使わない", async () => {
  const { oauth, create, tokenCalls } = setup();
  const { state } = begin(oauth);
  await oauth.callback({ code: "code", state });
  const restarted = create();
  assert.equal(restarted.signedIn, true);
  assert.equal(restarted.accountId, accountA);
  assert.equal(await restarted.accessToken(), "access-2");
  assert.equal(tokenCalls()[1].form.get("refresh_token"), "refresh-1");
  assert.equal(create({ clientId: "other-client" }).signedIn, false);
});

test("ZENN_STUDIO_CF_SESSION_ONLY 相当の指定では、ファイルを読まず書かない", async () => {
  const { oauth, create, storePath } = setup();
  const { state } = begin(oauth);
  await oauth.callback({ code: "code", state });
  const before = readFileSync(storePath, "utf8");
  const session = create({ sessionOnly: true });
  assert.equal(session.signedIn, false);
  const next = begin(session);
  await session.callback({ code: "code", state: next.state });
  assert.equal(session.signedIn, true);
  assert.equal(session.status().sessionOnly, true);
  await session.logout();
  assert.equal(readFileSync(storePath, "utf8"), before);
});

test("ログアウトは更新用トークンを失効させ、失効に失敗しても保存を消す", async () => {
  const { oauth, storePath, fetchMock } = setup();
  const { state } = begin(oauth);
  await oauth.callback({ code: "code", state });
  const original = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async (url, init) => {
    if (url.endsWith("/oauth2/revoke")) throw TypeError("offline");
    return original(url, init);
  });
  await oauth.logout();
  assert.equal(oauth.signedIn, false);
  assert.equal(existsSync(storePath), false);
  const revoked = fetchMock.mock.calls.filter(([url]) => url.endsWith("/oauth2/revoke"));
  assert.equal(revoked.length, 1);
  assert.equal(revoked[0][1]?.body?.get("token"), "refresh-1");
  await assert.rejects(oauth.accessToken(), { status: 401 });
});

test("更新の最中にログアウトしても、ログインは復活しない", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let refreshes = 0;
  const { oauth, storePath, clock } = setup({
    token: async (form) => {
      if (form.get("grant_type") === "refresh_token") {
        refreshes++;
        await gate;
        return Response.json({ access_token: "late", refresh_token: "late-r", expires_in: 3599 });
      }
      return Response.json({ access_token: "a", refresh_token: "r", expires_in: 3599 });
    },
  });
  const { state } = begin(oauth);
  await oauth.callback({ code: "code", state });
  clock.time += 3599_000;
  const pending = oauth.accessToken().catch((reason) => reason);
  await vi.waitFor(() => assert.equal(refreshes, 1));
  await oauth.logout();
  release();
  assert.equal((await pending).status, 401);
  assert.equal(oauth.signedIn, false);
  assert.equal(existsSync(storePath), false);
});

test.each(["token", "accounts"] as const)(
  "ログインの %s 応答を待つ間にログアウトしてもログインは復活しない",
  async (stage) => {
    const deferred = () => {
      let resolve!: () => void;
      const promise = new Promise<void>((done) => {
        resolve = done;
      });
      return { promise, resolve };
    };
    const started = deferred();
    const release = deferred();
    const pause = async () => {
      started.resolve();
      await release.promise;
    };
    const { oauth, storePath, calls } = setup({
      token: async () => {
        if (stage === "token") await pause();
        return Response.json({ access_token: "late", refresh_token: "late-r" });
      },
      accounts: async () => {
        if (stage === "accounts") await pause();
        return Response.json({ result: [{ id: accountA }, { id: accountB }] });
      },
    });
    const { state } = begin(oauth);
    const pending = oauth.callback({ code: "code", state });
    await started.promise;
    await oauth.logout();
    release.resolve();
    await assert.rejects(pending, { status: 401 });
    assert.equal(oauth.signedIn, false);
    assert.equal(oauth.status().accounts, undefined);
    assert.equal(existsSync(storePath), false);
    assert.deepEqual(
      calls
        .filter(({ url }) => url.endsWith("/oauth2/revoke"))
        .map(({ form }) => form.get("token")),
      ["late-r"],
    );
  },
);
