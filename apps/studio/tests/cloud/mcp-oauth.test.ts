import assert from "node:assert/strict";
import { afterEach, test, vi } from "vite-plus/test";
import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { AuthorizationError, OAuthError } from "@cloudflare/workers-oauth-provider";
import { encode, GithubTokenRefresh } from "../../src/cloud/auth.ts";
import {
  createMcpOAuthProvider,
  exchangeMcpToken,
  mcpDefaultHandler,
  type McpContext,
  type McpEnv,
  type McpProps,
} from "../../src/cloud/mcp-oauth.ts";

// The real module imports `cloudflare:workers`, which only the Workers runtime provides.
vi.mock("@cloudflare/workers-oauth-provider", () => {
  class OAuthError extends Error {
    constructor(
      readonly code: string,
      readonly options: { description: string },
    ) {
      super(code);
    }
  }
  class AuthorizationError extends Error {
    readonly description: string;
    readonly redirectTo?: string;
    constructor(
      readonly code: string,
      options: { description: string; redirectUri?: string },
    ) {
      super(code);
      this.description = options.description;
      this.redirectTo = options.redirectUri && `${options.redirectUri}?error=${code}`;
    }
  }
  class CimdFetchError extends Error {}
  class OAuthProvider {
    static created: { options: Record<string, unknown> }[] = [];
    constructor(readonly options: Record<string, unknown>) {
      OAuthProvider.created.push(this);
    }
    fetch = vi.fn(async () => new Response("provider"));
  }
  return {
    AuthorizationError,
    CimdFetchError,
    OAuthError,
    OAuthProvider,
    authorizationErrorRedirect: (request: { redirectUri: string; state?: string }, code: string) =>
      `${request.redirectUri}?error=${code}&state=${request.state}`,
  };
});

afterEach(() => vi.unstubAllGlobals());

const origin = "https://studio.example";
const callback = "http://localhost:8123/cb";
const maliciousName = `<img src=x onerror=alert(1)> & "quoted"`;
const context: McpContext = { waitUntil() {}, passThroughOnException() {} };

function oauthStub(name = maliciousName) {
  const request = {
    responseType: "code",
    clientId: "https://client.example/meta.json",
    redirectUri: callback,
    scope: [] as string[],
    state: "client-state",
  };
  let counter = 0;
  const open = new Set<string>();
  const completed: Record<string, unknown>[] = [];
  const stub = {
    parseAuthRequest: vi.fn(async () => ({ ...request })),
    describeConsent: vi.fn(async (value: typeof request) => ({
      clientId: value.clientId,
      clientName: name,
      clientDomain: "client.example",
      redirectUri: value.redirectUri,
      redirectHost: "localhost",
      redirectIsLoopback: true,
      scope: value.scope,
    })),
    beginConsent: vi.fn(async () => {
      const handle = "handle-" + ++counter;
      open.add(handle);
      return {
        handle,
        headers: new Headers({
          "Set-Cookie": `__Host-oauth-consent-${handle}=bound; Path=/`,
          "Content-Security-Policy": "frame-ancestors 'none'",
        }),
      };
    }),
    approveConsent: vi.fn(async (_request: Request, handle: string) => {
      if (!open.delete(handle))
        throw new AuthorizationError("invalid_request", { description: "The page expired" });
      return { request: { ...request }, headers: new Headers() };
    }),
    denyConsent: vi.fn(async (_request: Request, handle: string) => {
      if (!open.delete(handle))
        throw new AuthorizationError("invalid_request", { description: "The page expired" });
      return { request, redirectTo: callback + "?error=access_denied", headers: new Headers() };
    }),
    beginUpstream: vi.fn(async (_request: unknown, options: { headers?: Headers } = {}) => ({
      state: "upstream-state",
      headers: options.headers ?? new Headers(),
    })),
    finishUpstream: vi.fn(async () => ({
      request: { ...request },
      data: { verifier: "verifier" },
      headers: new Headers(),
    })),
    completeAuthorization: vi.fn(async (options: Record<string, unknown>) => {
      completed.push(options);
      return { redirectTo: callback + "?code=authorization-code&state=client-state" };
    }),
  };
  return { stub, completed, open };
}

function setup(name?: string) {
  const { stub, completed, open } = oauthStub(name);
  const studio = vi.fn(async () => new Response("studio"));
  const env: McpEnv = {
    APP_ORIGIN: origin,
    GITHUB_CLIENT_ID: "client",
    GITHUB_CLIENT_SECRET: "test-secret",
    GITHUB_APP_SLUG: "zenn-book-studio-test",
    SESSION_SECRET: "test-session-secret-at-least-32-characters",
    ASSETS: { fetch: async () => new Response("app") },
    OAUTH_KV: {},
    OAUTH_PROVIDER: stub as unknown as OAuthHelpers,
  };
  const handler = mcpDefaultHandler({ fetch: studio });
  return {
    stub,
    completed,
    open,
    studio,
    env,
    call: (request: Request) => handler.fetch(request, env, context),
  };
}

/** GitHub as the flow sees it: one installation holding a writable and a read-only repository. */
function stubGithub(
  options: { branches?: string[]; refresh?: "fail" | "ok" | "down" | "unreachable" } = {},
) {
  const repositories = [
    {
      full_name: "octo/book",
      description: `<script>alert("x")</script>`,
      private: true,
      default_branch: "main",
      archived: false,
      permissions: { push: true },
      pushed_at: "2026-01-02T00:00:00Z",
    },
    {
      full_name: "octo/read-only",
      description: null,
      private: false,
      default_branch: "main",
      archived: false,
      permissions: { push: false },
      pushed_at: "2026-01-01T00:00:00Z",
    },
  ];
  const branches = options.branches ?? ["main", "article/first", "-bad"];
  const calls: { url: string; body: Record<string, string> | null }[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const key = url.origin + url.pathname;
    calls.push({
      url: url.href,
      body:
        typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, string>) : null,
    });
    if (key === "https://github.com/login/oauth/access_token" && options.refresh === "unreachable")
      throw new TypeError("network down");
    if (key === "https://github.com/login/oauth/access_token" && options.refresh === "down")
      return new Response("unavailable", { status: 503 });
    if (key === "https://github.com/login/oauth/access_token")
      return options.refresh === "fail"
        ? Response.json({ error: "bad_refresh_token" })
        : Response.json({
            access_token: "ghu_new",
            expires_in: 28800,
            refresh_token: "ghr_new",
            refresh_token_expires_in: 15_000_000,
          });
    if (key === "https://api.github.com/user") return Response.json({ login: "octo", id: 42 });
    if (key === "https://api.github.com/user/installations")
      return Response.json({ installations: [{ id: 1 }] });
    if (key === "https://api.github.com/user/installations/1/repositories")
      return Response.json({ repositories });
    if (key === "https://api.github.com/repos/octo/book/branches")
      return Response.json(branches.map((name) => ({ name })));
    if (key.startsWith("https://api.github.com/repos/octo/book/git/ref/heads/")) {
      const name = decodeURIComponent(
        key.slice("https://api.github.com/repos/octo/book/git/ref/heads/".length),
      );
      return branches.includes(name)
        ? Response.json({ object: { sha: "abc" } })
        : new Response("", { status: 404 });
    }
    return new Response("", { status: 404 });
  });
  vi.stubGlobal("fetch", fetcher);
  return { calls };
}

const handleOf = (html: string) => /name="handle" value="([^"]+)"/.exec(html)?.[1] ?? "";
const loginCookie = (response: Response) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-studio-mcp="))
    ?.split(";")[0] ?? "";

function post(fields: Record<string, string>, cookie = "", headers: Record<string, string> = {}) {
  return new Request(origin + "/auth/mcp/consent", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/x-www-form-urlencoded",
      ...(cookie && { Cookie: cookie }),
      ...headers,
    },
    body: new URLSearchParams(fields),
  });
}

/** Runs the pages up to the repository list. */
async function signedIn(session: ReturnType<typeof setup>) {
  const client = await session.call(new Request(origin + "/authorize?client_id=x"));
  const consent = await session.call(
    post({ step: "client", decision: "approve", handle: handleOf(await client.text()) }),
  );
  assert.equal(consent.status, 302);
  const page = await session.call(
    new Request(origin + "/auth/mcp/callback?code=github-code&state=upstream-state"),
  );
  return { page, html: await page.text(), cookie: loginCookie(page) };
}

test("the first page shows the client with every client-supplied string escaped", async () => {
  const session = setup();
  const response = await session.call(new Request(origin + "/authorize?client_id=x"));
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.ok(!html.includes("<img"), "client name must not become markup");
  assert.match(html, /&#60;img src=x onerror=alert\(1\)&#62; &#38; &#34;quoted&#34;/);
  assert.match(html, /client\.example/);
  assert.match(html, /localhost/);
  assert.match(html, /このパソコン上のアプリ/);
  assert.match(html, /mcp:read/);
  assert.match(html, /mcp:write/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const policy = response.headers.get("Content-Security-Policy") ?? "";
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /default-src 'none'/);
  // A form-action would block the redirects to GitHub and to the client's callback.
  assert.ok(!policy.includes("form-action"));
  assert.ok(!policy.includes("script-src"));
});

test("other requests go to the web app", async () => {
  const session = setup();
  const response = await session.call(new Request(origin + "/api/library"));
  assert.equal(await response.text(), "studio");
  assert.equal(session.studio.mock.calls.length, 1);
  assert.equal(
    (await session.call(new Request(origin + "/authorize", { method: "POST" }))).status,
    405,
  );
});

test("consent posts need the app's Origin", async () => {
  const session = setup();
  const html = await (await session.call(new Request(origin + "/authorize"))).text();
  const fields = { step: "client", decision: "approve", handle: handleOf(html) };
  for (const headers of [{ Origin: "https://evil.example" }, { Origin: "" }]) {
    const response = await session.call(post(fields, "", headers));
    assert.equal(response.status, 403);
  }
  assert.equal(session.stub.approveConsent.mock.calls.length, 0);
});

test("approving the client sends the person to GitHub with state and PKCE", async () => {
  const session = setup();
  const html = await (await session.call(new Request(origin + "/authorize"))).text();
  const response = await session.call(
    post({ step: "client", decision: "approve", handle: handleOf(html) }),
  );
  assert.equal(response.status, 302);
  const target = new URL(response.headers.get("Location")!);
  assert.equal(target.origin + target.pathname, "https://github.com/login/oauth/authorize");
  assert.equal(target.searchParams.get("client_id"), "client");
  assert.equal(target.searchParams.get("redirect_uri"), origin + "/auth/mcp/callback");
  assert.equal(target.searchParams.get("state"), "upstream-state");
  assert.equal(target.searchParams.get("code_challenge_method"), "S256");
  // The challenge belongs to the verifier the provider keeps for the callback.
  const { data } = session.stub.beginUpstream.mock.calls[0][1] as unknown as {
    data: { verifier: string };
  };
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data.verifier));
  assert.equal(target.searchParams.get("code_challenge"), encode(new Uint8Array(digest)));
});

test("denying returns access_denied to the client", async () => {
  const session = setup();
  const html = await (await session.call(new Request(origin + "/authorize"))).text();
  const response = await session.call(
    post({ step: "client", decision: "deny", handle: handleOf(html) }),
  );
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("Location"), callback + "?error=access_denied");
  assert.equal(session.stub.beginUpstream.mock.calls.length, 0);
});

test("a handle can approve only once", async () => {
  const session = setup();
  const handle = handleOf(await (await session.call(new Request(origin + "/authorize"))).text());
  const fields = { step: "client", decision: "approve", handle };
  assert.equal((await session.call(post(fields))).status, 302);
  const again = await session.call(post(fields));
  assert.equal(again.status, 400);
  assert.match(await again.text(), /The page expired/);
});

test("the repository page lists only repositories the App is installed on and the person can write", async () => {
  stubGithub();
  const session = setup();
  const { page, html, cookie } = await signedIn(session);
  assert.equal(page.status, 200);
  assert.match(html, /octo/);
  assert.match(html, /value="octo\/book"/);
  assert.ok(!html.includes("octo/read-only"), "no push permission");
  assert.ok(!html.includes("<script>alert"), "descriptions are escaped");
  assert.match(html, /&#60;script&#62;alert\(&#34;x&#34;\)&#60;\/script&#62;/);
  assert.match(cookie, /^__Host-studio-mcp=/);
  const attributes = page.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-studio-mcp="))!;
  assert.match(attributes, /HttpOnly/);
  assert.match(attributes, /Secure/);
  assert.match(attributes, /SameSite=Lax/);
  assert.ok(!html.includes("ghu_"), "tokens never reach the page");
  assert.ok(!attributes.includes("ghu_"), "the cookie is sealed");
});

test("a repository without the App installed is refused on the server", async () => {
  stubGithub();
  const session = setup();
  const { html, cookie } = await signedIn(session);
  for (const repo of ["octo/other", "octo/read-only", "not a repo"]) {
    const response = await session.call(
      post({ step: "repo", decision: "approve", handle: handleOf(html), repo }, cookie),
    );
    assert.equal(response.status, 403, repo);
  }
  assert.equal(session.completed.length, 0);
  // Nothing was consumed, so the person can still choose a valid repository.
  assert.equal(session.open.has(handleOf(html)), true);
});

test("a post without the login cookie, or with another handle, is refused", async () => {
  stubGithub();
  const session = setup();
  const { html, cookie } = await signedIn(session);
  const handle = handleOf(html);
  const fields = { step: "repo", decision: "approve", handle, repo: "octo/book" };
  assert.equal((await session.call(post(fields))).status, 400);
  assert.equal(
    (await session.call(post({ ...fields, handle: "handle-other" }, cookie))).status,
    400,
  );
  const tampered = cookie.slice(0, -2) + (cookie.endsWith("AA") ? "BB" : "AA");
  assert.equal((await session.call(post(fields, tampered))).status, 400);
  assert.equal(
    session.stub.approveConsent.mock.calls.length,
    1,
    "only the client page was approved",
  );
});

test("choosing a repository shows its branches, default first, and only valid ones", async () => {
  stubGithub();
  const session = setup();
  const { html, cookie } = await signedIn(session);
  const response = await session.call(
    post({ step: "repo", decision: "approve", handle: handleOf(html), repo: "octo/book" }, cookie),
  );
  const branches = await response.text();
  assert.equal(response.status, 200);
  assert.match(branches, /<option value="main" selected>main（既定）<\/option>/);
  assert.match(branches, /<option value="article\/first">/);
  assert.ok(!branches.includes('value="-bad"'), "names the picker cannot open safely are left out");
  assert.notEqual(handleOf(branches), handleOf(html), "each page is its own transaction");
  assert.notEqual(loginCookie(response), cookie);
});

test("the whole flow fixes the repository and the branch in the grant's props", async () => {
  const github = stubGithub();
  const session = setup();
  const first = await signedIn(session);
  const branchPage = await session.call(
    post(
      { step: "repo", decision: "approve", handle: handleOf(first.html), repo: "octo/book" },
      first.cookie,
    ),
  );
  const cookie = loginCookie(branchPage);
  const done = await session.call(
    post(
      {
        step: "branch",
        decision: "approve",
        handle: handleOf(await branchPage.text()),
        branch: "article/first",
      },
      cookie,
    ),
  );
  assert.equal(done.status, 302);
  assert.equal(
    done.headers.get("Location"),
    callback + "?code=authorization-code&state=client-state",
  );
  assert.match(
    done.headers.getSetCookie().join("\n"),
    /__Host-studio-mcp=; .*Max-Age=0/,
    "the login cookie is cleared",
  );
  assert.equal(session.completed.length, 1);
  const grant = session.completed[0] as {
    userId: string;
    scope: string[];
    props: McpProps;
    metadata: unknown;
  };
  assert.equal(grant.userId, "42");
  assert.deepEqual(grant.scope, ["mcp:read", "mcp:write"]);
  assert.equal(grant.props.githubToken, "ghu_new");
  assert.equal(grant.props.githubRefreshToken, "ghr_new");
  assert.equal(typeof grant.props.githubTokenExpires, "number");
  assert.equal(grant.props.login, "octo");
  assert.equal(grant.props.userId, 42);
  assert.equal(grant.props.repo, "octo/book");
  assert.equal(grant.props.branch, "article/first");
  // The GitHub code was exchanged with PKCE and the MCP-specific redirect URI.
  const body = github.calls.find(
    (call) => call.url === "https://github.com/login/oauth/access_token",
  )!.body!;
  assert.equal(body.code, "github-code");
  assert.equal(body.code_verifier, "verifier");
  assert.equal(body.redirect_uri, origin + "/auth/mcp/callback");
});

test("only the supported scopes the client asked for are granted", async () => {
  stubGithub();
  const session = setup();
  session.stub.approveConsent.mockImplementation(async (_request, handle) => {
    session.open.delete(handle);
    return {
      request: {
        responseType: "code",
        clientId: "c",
        redirectUri: callback,
        scope: ["mcp:read", "admin", "mcp:read"],
        state: "s",
      },
      headers: new Headers(),
    };
  });
  const first = await signedIn(session);
  const branchPage = await session.call(
    post(
      { step: "repo", decision: "approve", handle: handleOf(first.html), repo: "octo/book" },
      first.cookie,
    ),
  );
  await session.call(
    post(
      {
        step: "branch",
        decision: "approve",
        handle: handleOf(await branchPage.text()),
        branch: "main",
      },
      loginCookie(branchPage),
    ),
  );
  assert.deepEqual((session.completed[0] as { scope: string[] }).scope, ["mcp:read"]);
});

test("a branch that does not exist or is not a valid name is refused", async () => {
  stubGithub();
  const session = setup();
  const first = await signedIn(session);
  const branchPage = await session.call(
    post(
      { step: "repo", decision: "approve", handle: handleOf(first.html), repo: "octo/book" },
      first.cookie,
    ),
  );
  const cookie = loginCookie(branchPage);
  const handle = handleOf(await branchPage.text());
  for (const branch of ["missing", "-bad", "a..b", "", "main\nx"]) {
    const response = await session.call(
      post({ step: "branch", decision: "approve", handle, branch }, cookie),
    );
    assert.equal(response.status, 400, JSON.stringify(branch));
  }
  assert.equal(session.completed.length, 0);
});

test("the repository is checked again when the branch is posted", async () => {
  stubGithub();
  const session = setup();
  const first = await signedIn(session);
  const branchPage = await session.call(
    post(
      { step: "repo", decision: "approve", handle: handleOf(first.html), repo: "octo/book" },
      first.cookie,
    ),
  );
  // The App is uninstalled while the branch page is open.
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    return url.pathname === "/user/installations"
      ? Response.json({ installations: [] })
      : new Response("", { status: 404 });
  });
  vi.stubGlobal("fetch", fetcher);
  const response = await session.call(
    post(
      {
        step: "branch",
        decision: "approve",
        handle: handleOf(await branchPage.text()),
        branch: "main",
      },
      loginCookie(branchPage),
    ),
  );
  assert.equal(response.status, 400);
  assert.equal(session.completed.length, 0);
});

test("GitHub declining or failing returns an error to the client", async () => {
  stubGithub();
  const session = setup();
  const declined = await session.call(
    new Request(origin + "/auth/mcp/callback?error=access_denied&state=upstream-state"),
  );
  assert.equal(
    declined.headers.get("Location"),
    callback + "?error=access_denied&state=client-state",
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("", { status: 500 })),
  );
  const failed = await session.call(
    new Request(origin + "/auth/mcp/callback?code=github-code&state=upstream-state"),
  );
  assert.equal(failed.headers.get("Location"), callback + "?error=server_error&state=client-state");
});

test("an unknown or reused callback state is rendered, never redirected", async () => {
  stubGithub();
  const session = setup();
  session.stub.finishUpstream.mockRejectedValueOnce(
    new AuthorizationError("invalid_request", { description: "state is not valid" }),
  );
  const response = await session.call(
    new Request(origin + "/auth/mcp/callback?code=github-code&state=forged"),
  );
  assert.equal(response.status, 400);
  assert.equal(response.headers.get("Location"), null);
});

function props(overrides: Partial<McpProps> = {}): McpProps {
  return {
    githubToken: "ghu_old",
    githubRefreshToken: "ghr_old",
    githubTokenExpires: Date.now() + 8 * 3600_000,
    login: "octo",
    userId: 42,
    repo: "octo/book",
    branch: "main",
    ...overrides,
  };
}

const exchange = (grantType: string, value: McpProps) =>
  exchangeMcpToken({
    grantType,
    props: value,
    env: setup().env,
  } as unknown as Parameters<typeof exchangeMcpToken>[0]);

test("a GitHub token that is still valid is kept, and the access token ends before it", async () => {
  const github = stubGithub();
  const result = await exchange("refresh_token", props());
  assert.deepEqual(result, { accessTokenTTL: 3600 });
  assert.equal(github.calls.length, 0);
  const soon = await exchange(
    "refresh_token",
    props({ githubTokenExpires: Date.now() + 5 * 60_000 + 20 * 60_000 }),
  );
  assert.ok(soon && soon.accessTokenTTL! > 19 * 60 && soon.accessTokenTTL! <= 20 * 60);
  assert.equal(github.calls.length, 0);
});

test("a GitHub token about to expire is renewed on refresh and the new props are stored", async () => {
  const github = stubGithub();
  const before = Date.now();
  const result = await exchange(
    "refresh_token",
    props({ githubTokenExpires: Date.now() + 4 * 60_000 }),
  );
  assert.equal(github.calls.length, 1);
  const body = github.calls[0].body!;
  assert.equal(body.grant_type, "refresh_token");
  assert.equal(body.refresh_token, "ghr_old");
  const renewed = result!.newProps as McpProps;
  assert.equal(renewed.githubToken, "ghu_new");
  assert.equal(renewed.githubRefreshToken, "ghr_new");
  assert.ok(renewed.githubTokenExpires! >= before + 28800 * 1000);
  assert.equal(renewed.repo, "octo/book", "the fixed repository and branch carry over");
  assert.equal(renewed.branch, "main");
  assert.equal(result!.accessTokenTTL, 3600);
});

test("a failed GitHub renewal ends the grant so the client signs in again", async () => {
  stubGithub({ refresh: "fail" });
  await assert.rejects(
    exchange("refresh_token", props({ githubTokenExpires: Date.now() - 1000 })),
    (error: unknown) => error instanceof OAuthError && error.code === "invalid_grant",
  );
});

test("a GitHub renewal that cannot reach GitHub keeps the grant and asks the client to retry", async () => {
  for (const refresh of ["down", "unreachable"] as const) {
    stubGithub({ refresh });
    await assert.rejects(
      exchange("refresh_token", props({ githubTokenExpires: Date.now() - 1000 })),
      (error: unknown) =>
        error instanceof OAuthError &&
        error.code === "temporarily_unavailable" &&
        (error.options as { statusCode?: number }).statusCode === 503,
    );
  }
});

test("the refresh coordinator answers 503 for a failure that is not GitHub rejecting the token", async () => {
  const storage = (put: () => Promise<void>) => ({
    get: async () => undefined,
    put,
    setAlarm: async () => {},
    deleteAll: async () => {},
  });
  const call = async (put: () => Promise<void>) => {
    const coordinator = new GithubTokenRefresh({ storage: storage(put) }, setup().env);
    return (
      await coordinator.fetch(new Request("https://internal/", { method: "POST", body: "ghr_old" }))
    ).status;
  };
  stubGithub({ refresh: "ok" });
  assert.equal(
    await call(async () => {
      throw new Error("storage failed");
    }),
    503,
  );
  stubGithub({ refresh: "fail" });
  assert.equal(await call(async () => {}), 401);
});

test("a refresh coordinator that answers 503 or 401 keeps or ends the grant", async () => {
  const cases = [
    [503, "temporarily_unavailable"],
    [401, "invalid_grant"],
  ] as const;
  for (const [status, code] of cases) {
    const { env } = setup();
    env.GITHUB_TOKEN_REFRESH = {
      getByName: () => ({ fetch: async () => new Response(null, { status }) }),
    } as unknown as McpEnv["GITHUB_TOKEN_REFRESH"];
    await assert.rejects(
      exchangeMcpToken({
        grantType: "refresh_token",
        props: props({ githubTokenExpires: Date.now() - 1000 }),
        env,
      } as unknown as Parameters<typeof exchangeMcpToken>[0]),
      (error: unknown) => error instanceof OAuthError && error.code === code,
    );
  }
});

test("an expiring GitHub token that cannot be renewed ends the grant", async () => {
  stubGithub();
  await assert.rejects(
    exchange(
      "refresh_token",
      props({
        githubRefreshToken: undefined,
        githubTokenExpires: Date.now() + 5 * 60_000 + 30_000,
      }),
    ),
    (error: unknown) => error instanceof OAuthError && error.code === "invalid_grant",
  );
});

test("GitHub tokens that do not expire only limit the access token to one hour", async () => {
  stubGithub();
  assert.deepEqual(
    await exchange(
      "authorization_code",
      props({ githubRefreshToken: undefined, githubTokenExpires: undefined }),
    ),
    { accessTokenTTL: 3600 },
  );
});

test("other grant types are left alone", async () => {
  const github = stubGithub();
  assert.equal(
    await exchange("urn:ietf:params:oauth:grant-type:token-exchange", props()),
    undefined,
  );
  assert.equal(github.calls.length, 0);
});

test("the provider is configured for CIMD, registration, and a seven day login", async () => {
  const worker = createMcpOAuthProvider({
    apiHandler: { fetch: async () => new Response("api") },
    defaultHandler: { fetch: async () => new Response("studio") },
  });
  const { env } = setup();
  assert.equal(
    await (await worker.fetch(new Request(origin + "/mcp"), env, context)).text(),
    "provider",
  );
  const { OAuthProvider } = (await import("@cloudflare/workers-oauth-provider")) as unknown as {
    OAuthProvider: { created: { options: Record<string, unknown> }[] };
  };
  const { options } = OAuthProvider.created.at(-1)!;
  assert.equal(options.apiRoute, "/mcp");
  assert.equal(options.authorizeEndpoint, "/authorize");
  assert.equal(options.tokenEndpoint, "/token");
  assert.equal(options.clientRegistrationEndpoint, "/register");
  assert.equal(options.clientIdMetadataDocumentEnabled, true);
  assert.equal(options.refreshTokenTTL, 7 * 24 * 3600);
  assert.equal(options.refreshTokenIdleTTL, undefined, "the login never slides past seven days");
  assert.ok((options.accessTokenTTL as number) <= 8 * 3600);
  assert.deepEqual(options.resourceMetadata, {
    resource: origin + "/mcp",
    authorization_servers: [origin],
    resource_name: "Zenn Book Studio",
  });
  assert.equal(options.tokenExchangeCallback, exchangeMcpToken);
  // One provider per origin.
  const created = OAuthProvider.created.length;
  await worker.fetch(new Request(origin + "/mcp"), env, context);
  assert.equal(OAuthProvider.created.length, created);
  await worker.fetch(
    new Request("https://other.example/mcp"),
    { ...env, APP_ORIGIN: "https://other.example" },
    context,
  );
  assert.equal(OAuthProvider.created.length, created + 1);
});
