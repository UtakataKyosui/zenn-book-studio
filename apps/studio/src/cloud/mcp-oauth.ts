/**
 * Sign-in for the remote MCP endpoint (`/mcp`).
 *
 * The Worker is the OAuth 2.1 authorization server (`@cloudflare/workers-oauth-provider`) and the
 * MCP endpoint is its protected resource. MCP clients receive tokens issued by this Worker; the
 * GitHub user token never leaves it. The provider stores it, with its refresh token, in `props`,
 * which it encrypts in `OAUTH_KV`, and hands it only to the handler of `/mcp` as `ctx.props`.
 * People sign in with the GitHub App that the web version already uses.
 *
 * Consent has three pages, and each one ends a one-time transaction of the provider:
 *
 * 1. Which client is asking, and for what. This comes before GitHub is contacted, so a client
 *    that someone registered a minute ago cannot ride on an earlier GitHub approval.
 * 2. After the GitHub sign-in: the repository. Only repositories the App is installed on, and
 *    that the person can push to, are offered.
 * 3. The branch to start from. The repository and the branch are fixed in `props`: the client can
 *    never reach another repository or another base.
 *
 * The server checks the repository and the branch again when the last page is posted. The state
 * between pages (the GitHub grant and the chosen repository) lives in a sealed, HttpOnly cookie
 * that expires in ten minutes, never in a form field.
 *
 * GitHub tokens last eight hours. `refresh_token` exchanges renew the GitHub token shortly before
 * it expires (`tokenExchangeCallback`), and every MCP access token is issued to expire before the
 * GitHub token it carries. A failed renewal ends the grant, so the client signs in again. The
 * whole login lasts at most seven days from the first consent, like the web session, because
 * the provider's refresh token has a fixed lifetime.
 *
 * Routes in this Worker:
 * - `/authorize`, `/token`, `/register` and the `/.well-known/*` metadata: the provider.
 * - `/auth/mcp/callback`, `/auth/mcp/consent`: this module. They sit outside `/mcp/`, because the
 *   provider treats everything under `/mcp/` as the protected resource.
 * - The rest goes to the web app.
 *
 * Clients register through Client ID Metadata Documents, or through Dynamic Client Registration
 * when they do not support that. Fetching a metadata document needs the
 * `global_fetch_strictly_public` compatibility flag.
 */
import {
  AuthorizationError,
  CimdFetchError,
  OAuthError,
  OAuthProvider,
  authorizationErrorRedirect,
} from "@cloudflare/workers-oauth-provider";
import type {
  OAuthHelpers,
  OAuthResourceAuth,
  TokenExchangeCallbackOptions,
  TokenExchangeCallbackResult,
} from "@cloudflare/workers-oauth-provider";
import {
  cookie,
  cookieValue,
  coordinatedRefresh,
  GithubAuthError,
  encode,
  maxSessionSeconds,
  refreshMarginMs,
  requestToken,
  seal,
  unseal,
  type CloudEnv,
} from "./auth.ts";
import { installationRepositories, installUrl } from "./github-app.ts";
import { GithubLibrary, HttpError } from "./github.ts";
import { logWorkerError } from "./observability.ts";
import { applySecurityHeaders, cspMode } from "./security-headers.ts";
import { consentPage, consentPath, consentPolicy, errorPage, scopeLabels } from "./mcp-consent.ts";
import { repositoryChoices, type RepositoryChoice } from "../shared/repositories.ts";
import { branchPage, validBranch, validRepository } from "../shared/repository-branches.ts";

/** What the provider keeps, encrypted, for each grant and passes to `/mcp` as `ctx.props`. */
export interface McpProps {
  githubToken: string;
  githubRefreshToken?: string;
  /** When `githubToken` stops working, in epoch milliseconds. Absent when the App's tokens do not expire. */
  githubTokenExpires?: number;
  login: string;
  userId: number;
  /** `owner/name`, fixed on the consent page. */
  repo: string;
  /** The branch fixed on the consent page; new work starts from it. */
  branch: string;
}

export interface McpEnv extends CloudEnv {
  /** The KV namespace of the provider. Only the provider reads it. */
  OAUTH_KV: unknown;
  /** Set by the provider on the environment of the default handler. */
  OAUTH_PROVIDER: OAuthHelpers;
}

export interface McpContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

/** What the handler of `/mcp` receives: the grant's props and the verified token. */
export interface McpApiContext extends McpContext {
  props: McpProps;
  auth: OAuthResourceAuth;
}

export interface McpHandler<Context = McpContext> {
  fetch(request: Request, env: McpEnv, ctx: Context): Response | Promise<Response>;
}

export interface McpWorker {
  fetch(request: Request, env: McpEnv, ctx: McpContext): Promise<Response>;
}

/** The protected resource. Its canonical URL is `APP_ORIGIN` plus this path. */
export const mcpResourcePath = "/mcp";
/** Granted when the client names none; a client can ask for fewer. `mcp:write` is needed to write. */
export const mcpScopes = Object.keys(scopeLabels);

const authorizePath = "/authorize";
const callbackPath = "/auth/mcp/callback";
const loginCookie = "__Host-studio-mcp";
const loginSeconds = 600;
const maxAccessTokenSeconds = 3600;
/** KV does not store anything that expires sooner. */
const minTokenSeconds = 60;
const maxRepositories = 100;
const maxBranchPages = 3;

interface Login {
  token: string;
  refreshToken?: string;
  tokenExpires?: number;
  login: string;
  userId: number;
  /** Chosen on the repository page. */
  repo?: string;
  /** The transaction the next post belongs to. */
  handle: string;
  expires: number;
}

function sealedLogin(login: Login, env: McpEnv) {
  return seal(login, env.SESSION_SECRET, loginCookie).then((value) => {
    if (value.length > 3800) throw Error("ログイン状態が大きすぎます");
    return cookie(loginCookie, value, loginSeconds);
  });
}

async function readLogin(request: Request, env: McpEnv, handle: string) {
  const login = await unseal<Login>(
    cookieValue(request, loginCookie),
    env.SESSION_SECRET,
    loginCookie,
  );
  return login && login.handle === handle ? login : null;
}

function respond(env: McpEnv, headers: Headers, body: BodyInit | null, status: number) {
  applySecurityHeaders(headers, cspMode(env.CSP_MODE));
  return new Response(body, { status, headers });
}

function page(env: McpEnv, html: string, headers = new Headers(), status = 200) {
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("Content-Security-Policy", consentPolicy);
  return respond(env, headers, html, status);
}

function redirect(env: McpEnv, location: string, headers = new Headers()) {
  headers.set("Location", location);
  headers.set("Cache-Control", "no-store");
  return respond(env, headers, null, 302);
}

function appendCookies(target: Headers, source: Headers) {
  for (const value of source.getSetCookie()) target.append("Set-Cookie", value);
}

const loginExpired = "ログインの有効期限が切れました。アプリからもう一度接続してください";

/** Answers a failure the person or the client caused. Anything else is a bug and propagates. */
function failure(env: McpEnv, error: unknown, headers = new Headers()) {
  if (error instanceof AuthorizationError) {
    // Only an error with a validated redirect URI may go back to the client.
    if (error.redirectTo) return redirect(env, error.redirectTo, headers);
    return page(env, errorPage(error.description), headers, 400);
  }
  if (error instanceof CimdFetchError)
    return page(env, errorPage("アプリの情報を取得できませんでした"), headers, 400);
  if (error instanceof HttpError)
    return page(env, errorPage(error.message), headers, error.status >= 500 ? 502 : error.status);
  throw error;
}

async function sha256(value: string) {
  return encode(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
  );
}

const githubHeaders = (token: string) => ({
  Authorization: "Bearer " + token,
  Accept: "application/vnd.github+json",
  "User-Agent": "zenn-book-studio",
});

/** Page 1: shows who is asking before anything is sent to GitHub. */
async function authorize(request: Request, env: McpEnv) {
  const oauth = env.OAUTH_PROVIDER;
  try {
    const authRequest = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(authRequest);
    const consent = await oauth.beginConsent(authRequest);
    return page(env, consentPage({ step: "client", details }, consent.handle), consent.headers);
  } catch (error) {
    return failure(env, error);
  }
}

/** GitHub sends the person back here. Page 2 follows. */
async function callback(request: Request, env: McpEnv) {
  const oauth = env.OAUTH_PROVIDER;
  try {
    const resumed = await oauth.finishUpstream<{ verifier: string }>(request);
    const authRequest = resumed.request;
    const params = new URL(request.url).searchParams;
    const code = params.get("code");
    if (params.get("error") || !code)
      return redirect(
        env,
        authorizationErrorRedirect(authRequest, "access_denied"),
        resumed.headers,
      );
    let grant;
    let user;
    try {
      grant = await requestToken(env, {
        code,
        redirect_uri: env.APP_ORIGIN + callbackPath,
        code_verifier: resumed.data.verifier,
      });
      const response = await fetch("https://api.github.com/user", {
        headers: githubHeaders(grant.token),
        signal: AbortSignal.timeout(15_000),
      });
      user = response.ok ? ((await response.json()) as { login?: unknown; id?: unknown }) : null;
      if (typeof user?.login !== "string" || typeof user.id !== "number") throw Error();
    } catch {
      return redirect(
        env,
        authorizationErrorRedirect(authRequest, "server_error", "GitHub login failed"),
        resumed.headers,
      );
    }
    const choices = repositoryChoices(await installationRepositories(grant.token));
    const details = await oauth.describeConsent(authRequest);
    const consent = await oauth.beginConsent(authRequest);
    appendCookies(consent.headers, resumed.headers);
    consent.headers.append(
      "Set-Cookie",
      await sealedLogin(
        {
          token: grant.token,
          refreshToken: grant.refreshToken,
          tokenExpires: grant.tokenExpires,
          login: user.login,
          userId: user.id,
          handle: consent.handle,
          expires: Date.now() + loginSeconds * 1000,
        },
        env,
      ),
    );
    return page(
      env,
      consentPage(
        {
          step: "repo",
          details,
          login: user.login,
          repositories: choices.slice(0, maxRepositories),
          installUrl: installUrl(env),
          truncated: choices.length > maxRepositories,
        },
        consent.handle,
      ),
      consent.headers,
    );
  } catch (error) {
    return failure(env, error);
  }
}

async function installedRepository(token: string, repo: string): Promise<RepositoryChoice | null> {
  if (!validRepository(repo)) return null;
  const choices = repositoryChoices(await installationRepositories(token));
  return choices.find((choice) => choice.fullName.toLowerCase() === repo.toLowerCase()) ?? null;
}

/** The default branch first, then the others in the order GitHub lists them. */
async function listBranches(token: string, repo: string, defaultBranch: string) {
  const library = new GithubLibrary(token, repo, "");
  const names: string[] = [];
  let truncated = false;
  for (let number = 1; number <= maxBranchPages; number++) {
    const raw = await library.api<unknown>(`/branches?per_page=100&page=${number}`);
    let found;
    try {
      found = branchPage(raw, number);
    } catch {
      throw new HttpError(502, "GitHubのブランチ一覧の形式が正しくありません");
    }
    names.push(...found.branches);
    if (found.nextPage === null) break;
    truncated = number === maxBranchPages;
  }
  const first = validBranch(defaultBranch) ? [defaultBranch] : [];
  return {
    branches: [...first, ...names.filter((name) => name !== defaultBranch)],
    truncated,
  };
}

async function branchExists(token: string, repo: string, branch: string) {
  try {
    await new GithubLibrary(token, repo, "").api(
      "/git/ref/heads/" + branch.split("/").map(encodeURIComponent).join("/"),
    );
    return true;
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return false;
    throw error;
  }
}

/** Grants what the client asked for among the supported scopes, or all of them if it named none. */
function grantedScopes(requested: string[]) {
  const supported = requested.filter((scope) => mcpScopes.includes(scope));
  return supported.length ? [...new Set(supported)] : mcpScopes;
}

function withoutLogin(headers: Headers) {
  headers.append("Set-Cookie", cookie(loginCookie, "", 0));
  return headers;
}

/** The form posts of all three pages. */
async function consent(request: Request, env: McpEnv) {
  if (request.headers.get("Origin") !== env.APP_ORIGIN)
    return respond(
      env,
      new Headers({ "Content-Type": "text/plain; charset=utf-8" }),
      "Forbidden",
      403,
    );
  const oauth = env.OAUTH_PROVIDER;
  try {
    const form = await request.formData();
    const field = (name: string) => {
      const value = form.get(name);
      return typeof value === "string" ? value : "";
    };
    const handle = field("handle");
    const step = field("step");
    if (field("decision") === "deny") {
      const denied = await oauth.denyConsent(request, handle);
      return redirect(env, denied.redirectTo, withoutLogin(denied.headers));
    }
    if (field("decision") !== "approve" || !["client", "repo", "branch"].includes(step))
      return page(env, errorPage("リクエストが正しくありません"), new Headers(), 400);

    if (step === "client") {
      const approved = await oauth.approveConsent(request, handle);
      const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
      const upstream = await oauth.beginUpstream(approved.request, {
        data: { verifier },
        headers: approved.headers,
      });
      const target = new URL("https://github.com/login/oauth/authorize");
      target.search = new URLSearchParams({
        client_id: env.GITHUB_CLIENT_ID,
        redirect_uri: env.APP_ORIGIN + callbackPath,
        state: upstream.state,
        code_challenge: await sha256(verifier),
        code_challenge_method: "S256",
      }).toString();
      return redirect(env, target.href, upstream.headers);
    }

    const login = await readLogin(request, env, handle);
    if (!login) return page(env, errorPage(loginExpired), withoutLogin(new Headers()), 400);

    if (step === "repo") {
      const choice = await installedRepository(login.token, field("repo"));
      if (!choice)
        return page(
          env,
          errorPage("GitHub App をインストールした、書き込めるリポジトリを選んでください"),
          new Headers(),
          403,
        );
      const { branches, truncated } = await listBranches(
        login.token,
        choice.fullName,
        choice.defaultBranch,
      );
      const approved = await oauth.approveConsent(request, handle);
      const details = await oauth.describeConsent(approved.request);
      const next = await oauth.beginConsent(approved.request);
      appendCookies(next.headers, approved.headers);
      next.headers.append(
        "Set-Cookie",
        await sealedLogin({ ...login, repo: choice.fullName, handle: next.handle }, env),
      );
      return page(
        env,
        consentPage(
          {
            step: "branch",
            details,
            login: login.login,
            repo: choice.fullName,
            defaultBranch: choice.defaultBranch,
            branches,
            truncated,
          },
          next.handle,
        ),
        next.headers,
      );
    }

    const branch = field("branch");
    const choice = login.repo ? await installedRepository(login.token, login.repo) : null;
    if (
      !choice ||
      !validBranch(branch) ||
      !(await branchExists(login.token, choice.fullName, branch))
    )
      return page(env, errorPage("リポジトリとブランチを選び直してください"), new Headers(), 400);
    const approved = await oauth.approveConsent(request, handle);
    const props: McpProps = {
      githubToken: login.token,
      githubRefreshToken: login.refreshToken,
      githubTokenExpires: login.tokenExpires,
      login: login.login,
      userId: login.userId,
      repo: choice.fullName,
      branch,
    };
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: String(login.userId),
      metadata: { login: login.login, repo: props.repo, branch },
      scope: grantedScopes(approved.request.scope),
      props,
    });
    return redirect(env, redirectTo, withoutLogin(approved.headers));
  } catch (error) {
    return failure(env, error);
  }
}

/** Routes of the sign-in flow; the rest of the requests go to `studio`, the web app. */
export function mcpDefaultHandler(studio: McpHandler): McpHandler {
  return {
    async fetch(request, env, ctx) {
      const { pathname } = new URL(request.url);
      const routes: Record<string, [string, (request: Request, env: McpEnv) => Promise<Response>]> =
        {
          [authorizePath]: ["GET", authorize],
          [callbackPath]: ["GET", callback],
          [consentPath]: ["POST", consent],
        };
      const route = routes[pathname];
      if (!route) return studio.fetch(request, env, ctx);
      if (request.method !== route[0])
        return respond(env, new Headers({ Allow: route[0] }), null, 405);
      try {
        return await route[1](request, env);
      } catch (error) {
        logWorkerError(request, 500, error);
        return respond(
          env,
          new Headers({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }),
          "サーバー内部でエラーが発生しました。時間をおいて再試行してください",
          500,
        );
      }
    },
  };
}

/**
 * Keeps the GitHub token valid for the MCP access token being issued. It renews the token when
 * it expires within {@link refreshMarginMs}. When GitHub refuses the token it ends the grant, and the
 * client asks the person to sign in again; when GitHub cannot be reached it answers
 * `temporarily_unavailable` and keeps the grant for a retry.
 */
export async function exchangeMcpToken(
  options: TokenExchangeCallbackOptions<McpEnv>,
): Promise<TokenExchangeCallbackResult | void> {
  const type: string = options.grantType;
  if (type !== "authorization_code" && type !== "refresh_token") return;
  const current = options.props as McpProps;
  let props = current;
  if (
    current.githubRefreshToken &&
    current.githubTokenExpires !== undefined &&
    current.githubTokenExpires - Date.now() <= refreshMarginMs
  ) {
    try {
      const grant = await coordinatedRefresh(options.env, current.githubRefreshToken);
      props = {
        ...current,
        githubToken: grant.token,
        githubRefreshToken: grant.refreshToken,
        githubTokenExpires: grant.tokenExpires,
      };
    } catch (error) {
      // A grant is ended only when GitHub refused the token; otherwise the client can retry it.
      if (error instanceof GithubAuthError && !error.rejected)
        throw new OAuthError("temporarily_unavailable", {
          description: "GitHub is unavailable",
          statusCode: 503,
        });
      throw new OAuthError("invalid_grant", { description: "GitHub login expired" });
    }
  }
  // The access token must not outlive the GitHub token it carries.
  const remaining =
    props.githubTokenExpires === undefined
      ? Infinity
      : Math.floor((props.githubTokenExpires - Date.now() - refreshMarginMs) / 1000);
  const accessTokenTTL = Math.min(maxAccessTokenSeconds, remaining);
  if (accessTokenTTL < minTokenSeconds)
    throw new OAuthError("invalid_grant", { description: "GitHub login expired" });
  return props === current ? { accessTokenTTL } : { newProps: props, accessTokenTTL };
}

/**
 * The Worker entry for sign-in plus the protected endpoint.
 *
 * `apiHandler` serves `/mcp` and receives `ctx.props` ({@link McpProps}) and `ctx.auth`
 * (`ctx.auth.scope` must contain `mcp:write` before anything is written). `defaultHandler`
 * is the web app, which receives every other request after the sign-in routes.
 *
 * The provider needs the canonical URL of the resource when it is built, which depends on
 * `APP_ORIGIN`, so it is built on the first request and kept for each origin.
 */
export function createMcpOAuthProvider({
  apiHandler,
  defaultHandler,
}: {
  apiHandler: McpHandler<McpApiContext>;
  defaultHandler: McpHandler;
}): McpWorker {
  const handler = mcpDefaultHandler(defaultHandler);
  const providers = new Map<string, OAuthProvider<McpEnv>>();
  return {
    fetch(request, env, ctx) {
      let provider = providers.get(env.APP_ORIGIN);
      if (!provider) {
        provider = new OAuthProvider<McpEnv>({
          apiRoute: mcpResourcePath,
          apiHandler: apiHandler as unknown as Required<ExportedHandler<McpEnv>>,
          defaultHandler: handler as unknown as Required<ExportedHandler<McpEnv>>,
          authorizeEndpoint: authorizePath,
          tokenEndpoint: "/token",
          clientRegistrationEndpoint: "/register",
          scopesSupported: mcpScopes,
          resourceMetadata: {
            resource: env.APP_ORIGIN + mcpResourcePath,
            authorization_servers: [env.APP_ORIGIN],
            resource_name: "Zenn Book Studio",
          },
          clientIdMetadataDocumentEnabled: true,
          accessTokenTTL: maxAccessTokenSeconds,
          refreshTokenTTL: maxSessionSeconds,
          tokenExchangeCallback: exchangeMcpToken,
        });
        providers.set(env.APP_ORIGIN, provider);
      }
      return provider.fetch(request, env, ctx as ExecutionContext);
    },
  };
}
