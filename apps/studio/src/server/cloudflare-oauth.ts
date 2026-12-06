import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const authorizeUrl = "https://dash.cloudflare.com/oauth2/auth";
const tokenUrl = "https://dash.cloudflare.com/oauth2/token";
const revokeUrl = "https://dash.cloudflare.com/oauth2/revoke";
const accountsUrl = "https://api.cloudflare.com/client/v4/accounts?per_page=50";

/** ai.read runs Workers AI, account-settings.read lets the account ID be looked up, offline_access issues a refresh token. */
const scopes = "ai.read account-settings.read offline_access";
const accountIdPattern = /^[0-9a-f]{32}$/;
const loginTtl = 10 * 60_000;
const refreshMargin = 60_000;
const maxPendingLogins = 10;

export const loginRequiredMessage =
  "Cloudflare のログインが切れました。「Cloudflare でログイン」からやり直してください";

/** A failure whose message is written for the user. */
export class CloudflareLoginError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "CloudflareLoginError";
    this.status = status;
  }
}

export interface CloudflareAccount {
  id: string;
  name: string;
}

export interface CloudflareOAuthOptions {
  /** The OAuth client ID. Defaults to ZENN_STUDIO_CF_CLIENT_ID; without one, sign-in is off. */
  clientId?: string;
  /** Keep the refresh token in memory only. Defaults to ZENN_STUDIO_CF_SESSION_ONLY=1. */
  sessionOnly?: boolean;
  /** Where the refresh token is saved. Defaults to the user's config directory. */
  storePath?: string;
  fetch?: typeof fetch;
  now?: () => number;
}

export type CloudflareOAuth = ReturnType<typeof createCloudflareOAuth>;

interface PendingLogin {
  verifier: string;
  redirectUri: string;
  returnTo: string;
  expires: number;
}

interface Saved {
  refreshToken: string;
  accountId: string;
}

interface TokenResponse {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  error?: unknown;
}

const randomToken = () => randomBytes(32).toString("base64url");

/** The PKCE `S256` code challenge of a verifier (RFC 7636). */
export const pkceChallenge = (verifier: string) =>
  createHash("sha256").update(verifier).digest("base64url");

/** `<config directory>/zenn-book-studio/cloudflare.json`; the config directory is %APPDATA% on Windows. */
export function defaultStorePath() {
  const config =
    process.platform === "win32"
      ? (process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"))
      : join(homedir(), ".config");
  return join(config, "zenn-book-studio", "cloudflare.json");
}

/** A path on the studio origin; anything that could lead elsewhere falls back to the top page. */
export function safeReturnTo(value: unknown) {
  if (typeof value !== "string" || value.length > 512) return "/";
  const escapes = value.includes("\\") || value.split("").some((char) => char.charCodeAt(0) < 32);
  return value.startsWith("/") && !value.startsWith("//") && !escapes ? value : "/";
}

function readSaved(path: string, clientId: string): Saved | null {
  try {
    const data = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    return data.clientId === clientId &&
      typeof data.refreshToken === "string" &&
      data.refreshToken &&
      typeof data.accountId === "string" &&
      accountIdPattern.test(data.accountId)
      ? { refreshToken: data.refreshToken, accountId: data.accountId }
      : null;
  } catch {
    return null;
  }
}

/** Writes to a temporary file and renames it, so the mode is `0600` even when the file already existed. */
function writeSaved(path: string, clientId: string, { refreshToken, accountId }: Saved) {
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(temporary, JSON.stringify({ version: 1, clientId, refreshToken, accountId }), {
      mode: 0o600,
    });
    chmodSync(temporary, 0o600);
    renameSync(temporary, path);
  } catch {
    rmSync(temporary, { force: true });
    throw new CloudflareLoginError(
      "Cloudflare のログイン情報を保存できませんでした。保存しない場合は ZENN_STUDIO_CF_SESSION_ONLY=1 で起動してください",
      500,
    );
  }
}

/**
 * Sign in with Cloudflare for Workers AI, as a public OAuth client (authorization code with PKCE, no secret).
 * The refresh token is saved in the config directory; the access token only lives in memory.
 */
export function createCloudflareOAuth(options: CloudflareOAuthOptions = {}) {
  const clientId = (options.clientId ?? process.env.ZENN_STUDIO_CF_CLIENT_ID ?? "").trim();
  const sessionOnly = options.sessionOnly ?? process.env.ZENN_STUDIO_CF_SESSION_ONLY === "1";
  const storePath = options.storePath ?? defaultStorePath();
  const request = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const now = options.now ?? Date.now;
  const configured = clientId !== "";

  const logins = new Map<string, PendingLogin>();
  let loaded = false;
  let refreshToken: string | null = null;
  let accountId: string | null = null;
  let access: { token: string; expires: number } | null = null;
  /** Signed in, but the writer has several accounts and has not chosen one. Never saved. */
  let choosing: {
    refreshToken: string;
    access: { token: string; expires: number };
    accounts: CloudflareAccount[];
  } | null = null;
  let refreshing: Promise<string> | null = null;
  /** Bumped by logout so a refresh that finishes afterwards does not sign the writer back in. */
  let generation = 0;

  function load() {
    if (loaded) return;
    loaded = true;
    if (!configured || sessionOnly) return;
    const saved = readSaved(storePath, clientId);
    if (saved) ({ refreshToken, accountId } = saved);
  }

  function forget() {
    generation++;
    refreshToken = accountId = access = choosing = null;
    if (!sessionOnly) rmSync(storePath, { force: true });
  }

  async function token(body: Record<string, string>) {
    let response: Response;
    try {
      response = await request(tokenUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: new URLSearchParams({ client_id: clientId, ...body }),
      });
    } catch {
      throw new CloudflareLoginError(
        "Cloudflare に接続できませんでした。通信状況を確認してください",
        502,
      );
    }
    const data = (await response.json().catch(() => ({}))) as TokenResponse;
    if (!response.ok || typeof data.access_token !== "string" || !data.access_token) {
      const rejected = data.error === "invalid_grant";
      throw new CloudflareLoginError(
        rejected ? loginRequiredMessage : "Cloudflare の認証に失敗しました。もう一度お試しください",
        rejected ? 401 : 502,
      );
    }
    const seconds =
      typeof data.expires_in === "number" && data.expires_in > 0 ? data.expires_in : 3600;
    return {
      accessToken: data.access_token,
      refreshToken:
        typeof data.refresh_token === "string" && data.refresh_token ? data.refresh_token : null,
      expires: now() + seconds * 1000,
    };
  }

  async function accounts(accessToken: string): Promise<CloudflareAccount[]> {
    let response: Response;
    try {
      response = await request(accountsUrl, {
        headers: { Authorization: "Bearer " + accessToken, Accept: "application/json" },
      });
    } catch {
      throw new CloudflareLoginError(
        "Cloudflare に接続できませんでした。通信状況を確認してください",
        502,
      );
    }
    const data = (await response.json().catch(() => null)) as { result?: unknown } | null;
    if (!response.ok || !Array.isArray(data?.result))
      throw new CloudflareLoginError("Cloudflare のアカウントを取得できませんでした", 502);
    return data.result.flatMap((item: { id?: unknown; name?: unknown }) =>
      typeof item?.id === "string" && accountIdPattern.test(item.id)
        ? [{ id: item.id, name: typeof item.name === "string" ? item.name : item.id }]
        : [],
    );
  }

  async function revoke(value: string) {
    try {
      await request(revokeUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          token: value,
          token_type_hint: "refresh_token",
        }),
      });
    } catch {
      /* The saved sign-in is deleted either way. */
    }
  }

  function signIn(
    next: { refreshToken: string; access: { token: string; expires: number } },
    id: string,
  ) {
    if (!sessionOnly)
      writeSaved(storePath, clientId, { refreshToken: next.refreshToken, accountId: id });
    // Memory changes only once the file has the new refresh token.
    refreshToken = next.refreshToken;
    accountId = id;
    access = next.access;
    choosing = null;
  }

  async function refreshAccess(): Promise<string> {
    load();
    const current = refreshToken;
    if (!current || !accountId) throw new CloudflareLoginError(loginRequiredMessage, 401);
    const started = generation;
    let next;
    try {
      next = await token({ grant_type: "refresh_token", refresh_token: current });
    } catch (error) {
      // The refresh token no longer works, so keeping it would only repeat the failure.
      if (error instanceof CloudflareLoginError && error.status === 401 && started === generation)
        forget();
      throw error;
    }
    if (started !== generation) {
      if (next.refreshToken) await revoke(next.refreshToken);
      throw new CloudflareLoginError(loginRequiredMessage, 401);
    }
    const renewed = next.refreshToken ?? current;
    if (renewed !== current && !sessionOnly)
      writeSaved(storePath, clientId, { refreshToken: renewed, accountId });
    refreshToken = renewed;
    access = { token: next.accessToken, expires: next.expires };
    return next.accessToken;
  }

  /** Gets a new access token. `rejected` is one that was refused, so a refresh that already replaced it is not repeated. */
  function refresh(rejected?: string) {
    if (rejected !== undefined && access && access.token !== rejected && !refreshing)
      return Promise.resolve(access.token);
    refreshing ??= refreshAccess().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  /** An access token with more than a minute left, refreshing it first when needed. */
  async function accessToken() {
    load();
    if (!configured || !refreshToken || !accountId)
      throw new CloudflareLoginError(loginRequiredMessage, 401);
    if (access && access.expires - now() > refreshMargin) return access.token;
    return refresh();
  }

  return {
    configured,
    sessionOnly,

    /** Whether Workers AI can be called as the signed-in writer. */
    get signedIn() {
      load();
      return configured && !!refreshToken && !!accountId;
    },

    get accountId() {
      load();
      return accountId;
    },

    status() {
      load();
      return {
        configured,
        signedIn: configured && !!refreshToken && !!accountId,
        ...(configured && accountId && refreshToken && { accountId }),
        ...(choosing && { accounts: choosing.accounts }),
        sessionOnly,
      };
    },

    /** The authorization URL. `redirectUri` is where this server listens, and `returnTo` where the writer goes afterwards. */
    start(redirectUri: string, returnTo?: unknown) {
      if (!configured)
        throw new CloudflareLoginError(
          "Cloudflare の OAuth クライアントが設定されていません（ZENN_STUDIO_CF_CLIENT_ID）",
        );
      const time = now();
      for (const [state, login] of logins) if (login.expires <= time) logins.delete(state);
      while (logins.size >= maxPendingLogins) logins.delete(logins.keys().next().value!);
      const state = randomToken();
      const verifier = randomToken();
      logins.set(state, {
        verifier,
        redirectUri,
        returnTo: safeReturnTo(returnTo),
        expires: time + loginTtl,
      });
      const target = new URL(authorizeUrl);
      target.search = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: scopes,
        state,
        code_challenge: pkceChallenge(verifier),
        code_challenge_method: "S256",
      }).toString();
      return target.href;
    },

    /** Finishes the authorization the redirect carries. Resolves to where the writer returns to. */
    async callback(params: { code?: string | null; state?: string | null; error?: string | null }) {
      const login = params.state ? logins.get(params.state) : undefined;
      // A state works once, whatever happens next.
      if (params.state) logins.delete(params.state);
      if (!login || login.expires <= now())
        throw new CloudflareLoginError(
          "ログインの手続きが無効か、期限切れです。もう一度お試しください",
        );
      if (params.error)
        throw new CloudflareLoginError(
          params.error === "access_denied"
            ? "Cloudflare でのログインが許可されませんでした"
            : "Cloudflare でのログインに失敗しました",
        );
      if (!params.code)
        throw new CloudflareLoginError("Cloudflare からの応答に認可コードがありません");
      const started = generation;
      const exchanged = await token({
        grant_type: "authorization_code",
        code: params.code,
        redirect_uri: login.redirectUri,
        code_verifier: login.verifier,
      });
      if (!exchanged.refreshToken) {
        throw new CloudflareLoginError(
          "Cloudflare から更新用のトークンが返されませんでした。もう一度お試しください",
          502,
        );
      }
      const refresh = exchanged.refreshToken;
      const rejectCancelledLogin = async () => {
        await revoke(refresh);
        throw new CloudflareLoginError(loginRequiredMessage, 401);
      };
      if (started !== generation) return rejectCancelledLogin();
      let list: CloudflareAccount[];
      try {
        list = await accounts(exchanged.accessToken);
      } catch (error) {
        await revoke(refresh);
        throw error;
      }
      if (started !== generation) return rejectCancelledLogin();
      if (list.length === 0) {
        await revoke(exchanged.refreshToken);
        // An empty list also comes back when the token lacks a scope, so this does not say the writer has no account.
        throw new CloudflareLoginError(
          "Cloudflare のアカウントを取得できませんでした。認可の権限が足りない可能性があります。「Cloudflare でログイン」をやり直してください",
        );
      }
      const next = {
        refreshToken: exchanged.refreshToken,
        access: { token: exchanged.accessToken, expires: exchanged.expires },
      };
      if (list.length === 1) signIn(next, list[0].id);
      else {
        // The previous sign-in stays until an account is chosen.
        choosing = { ...next, accounts: list };
      }
      return login.returnTo;
    },

    /** Chooses among the accounts offered after sign-in. */
    selectAccount(id: string) {
      if (!choosing?.accounts.some((account) => account.id === id))
        throw new CloudflareLoginError(
          "選べるアカウントではありません。もう一度ログインしてください",
        );
      signIn(choosing, id);
    },

    accessToken,
    refresh,

    /** Revokes the refresh token and deletes the saved sign-in, even when revoking fails. */
    async logout() {
      if (!configured) return;
      load();
      const tokens = [refreshToken, choosing?.refreshToken].filter(
        (value): value is string => !!value,
      );
      logins.clear();
      forget();
      await Promise.all(tokens.map(revoke));
    },
  };
}
