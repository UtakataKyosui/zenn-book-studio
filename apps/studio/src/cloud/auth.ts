export interface CloudEnv {
  APP_ORIGIN: string;
  /** Client ID and secret of the GitHub App (not the App ID). */
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  /** Slug of the GitHub App; the install link is shown only when it is set. */
  GITHUB_APP_SLUG?: string;
  SESSION_SECRET: string;
  /** Sign in with Cloudflare is offered only when both are set. */
  CLOUDFLARE_CLIENT_ID?: string;
  CLOUDFLARE_CLIENT_SECRET?: string;
  /** Space-separated OAuth scopes to request, when the client was registered with others. */
  CLOUDFLARE_OAUTH_SCOPES?: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export interface Session {
  token: string;
  /** Rotated on every refresh; present only when the App expires user tokens. */
  refreshToken?: string;
  /** When the access token stops working. `expires` is when the whole session ends. */
  tokenExpires?: number;
  login: string;
  userId?: number;
  repo?: string;
  branch?: string;
  expires: number;
}

const encoder = new TextEncoder();
const tokenUrl = "https://github.com/login/oauth/access_token";
const maxSessionSeconds = 7 * 24 * 3600;
/** The access token is renewed this early, so one lost refresh race does not end the session. */
const refreshMarginMs = 5 * 60_000;
export const sessionCookie = "__Host-studio";
const stateCookie = "__Host-studio-oauth";

export function encode(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (n) => String.fromCharCode(n)).join(""))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export function decode(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );
}

async function key(secret: string) {
  if (!secret || secret.length < 32) throw Error("SESSION_SECRETを32文字以上で設定してください");
  return crypto.subtle.importKey(
    "raw",
    await crypto.subtle.digest("SHA-256", encoder.encode(secret)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}

export async function seal(value: object, secret: string, purpose: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(purpose) },
    await key(secret),
    encoder.encode(JSON.stringify(value)),
  );
  return encode(iv) + "." + encode(new Uint8Array(ciphertext));
}

export async function unseal<T>(value: string, secret: string, purpose: string): Promise<T | null> {
  try {
    const [iv, ciphertext] = value.split(".");
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decode(iv), additionalData: encoder.encode(purpose) },
      await key(secret),
      decode(ciphertext),
    );
    const data = JSON.parse(new TextDecoder().decode(plaintext));
    return typeof data.expires === "number" && data.expires > Date.now() ? data : null;
  } catch {
    return null;
  }
}

export function cookieValue(request: Request, name: string) {
  return (
    request.headers
      .get("Cookie")
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(name + "="))
      ?.slice(name.length + 1) ?? ""
  );
}

export function cookie(name: string, value: string, seconds: number) {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;
}

export async function readSession(request: Request, env: CloudEnv) {
  return unseal<Session>(cookieValue(request, sessionCookie), env.SESSION_SECRET, sessionCookie);
}

export async function writeSession(session: Session, env: CloudEnv) {
  const value = await seal(session, env.SESSION_SECRET, sessionCookie);
  if (value.length > 3800) throw Error("セッションが大きすぎます");
  return cookie(
    sessionCookie,
    value,
    Math.max(0, Math.floor((session.expires - Date.now()) / 1000)),
  );
}

interface TokenGrant {
  token: string;
  refreshToken?: string;
  tokenExpires?: number;
  /** End of the session this grant supports. */
  expires: number;
}

/** Posts to the token endpoint, which answers 200 with an `error` field on failure. */
async function requestToken(env: CloudEnv, params: Record<string, string>): Promise<TokenGrant> {
  const now = Date.now();
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      ...params,
    }),
  });
  const data = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    refresh_token_expires_in?: number;
  };
  if (!response.ok || !data.access_token) throw Error("GitHubの認証に失敗しました");
  const tokenExpires = data.expires_in ? now + data.expires_in * 1000 : undefined;
  if (!data.refresh_token)
    return {
      token: data.access_token,
      tokenExpires,
      expires: now + Math.min(data.expires_in ?? 28800, 28800) * 1000,
    };
  return {
    token: data.access_token,
    refreshToken: data.refresh_token,
    tokenExpires,
    expires:
      now + Math.min(data.refresh_token_expires_in ?? maxSessionSeconds, maxSessionSeconds) * 1000,
  };
}

/**
 * Renews the user access token shortly before it expires.
 * Returns null when no usable token is left, and `cookie` when the session changed.
 * Refresh tokens are single use, so a request that loses a race keeps the old token until it expires.
 */
export async function refreshSession(
  session: Session,
  env: CloudEnv,
): Promise<{ session: Session; cookie?: string } | null> {
  if (!session.refreshToken || !session.tokenExpires) return { session };
  if (session.tokenExpires - Date.now() > refreshMarginMs) return { session };
  try {
    const grant = await requestToken(env, {
      grant_type: "refresh_token",
      refresh_token: session.refreshToken,
    });
    const renewed = {
      ...session,
      token: grant.token,
      refreshToken: grant.refreshToken,
      tokenExpires: grant.tokenExpires,
      // The session keeps its original end; a refresh never extends it.
      expires: session.expires,
    };
    return { session: renewed, cookie: await writeSession(renewed, env) };
  } catch {
    return session.tokenExpires > Date.now() ? { session } : null;
  }
}

export async function authRoute(request: Request, env: CloudEnv): Promise<Response | null> {
  const url = new URL(request.url);
  const redirect = env.APP_ORIGIN + "/auth/callback";
  if (url.pathname === "/auth/login" && request.method === "GET") {
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET)
      throw Error("GitHub OAuthを設定してください");
    const state = encode(crypto.getRandomValues(new Uint8Array(32)));
    const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = encode(
      new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))),
    );
    const target = new URL("https://github.com/login/oauth/authorize");
    target.search = new URLSearchParams({
      client_id: env.GITHUB_CLIENT_ID,
      redirect_uri: redirect,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();
    const value = await seal(
      { state, verifier, expires: Date.now() + 600_000 },
      env.SESSION_SECRET,
      stateCookie,
    );
    return new Response(null, {
      status: 302,
      headers: { Location: target.href, "Set-Cookie": cookie(stateCookie, value, 600) },
    });
  }
  if (url.pathname === "/auth/callback" && request.method === "GET") {
    const state = await unseal<{ state: string; verifier: string; expires: number }>(
      cookieValue(request, stateCookie),
      env.SESSION_SECRET,
      stateCookie,
    );
    if (!state || url.searchParams.get("state") !== state.state || !url.searchParams.get("code"))
      return new Response("ログインをやり直してください", { status: 400 });
    const grant = await requestToken(env, {
      code: url.searchParams.get("code")!,
      redirect_uri: redirect,
      code_verifier: state.verifier,
    });
    const userResponse = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: "Bearer " + grant.token,
        Accept: "application/vnd.github+json",
        "User-Agent": "zenn-book-studio",
      },
    });
    if (!userResponse.ok) throw Error("GitHubのユーザー情報を取得できません");
    const user = (await userResponse.json()) as { login: string; id: number };
    const headers = new Headers({ Location: "/" });
    headers.append(
      "Set-Cookie",
      await writeSession(
        {
          token: grant.token,
          refreshToken: grant.refreshToken,
          tokenExpires: grant.tokenExpires,
          login: user.login,
          userId: user.id,
          expires: grant.expires,
        },
        env,
      ),
    );
    headers.append("Set-Cookie", cookie(stateCookie, "", 0));
    return new Response(null, { status: 302, headers });
  }
  if (url.pathname === "/auth/logout" && request.method === "POST") {
    if (request.headers.get("Origin") !== env.APP_ORIGIN)
      return new Response("Forbidden", { status: 403 });
    return new Response(null, {
      status: 303,
      headers: { Location: "/", "Set-Cookie": cookie(sessionCookie, "", 0) },
    });
  }
  return null;
}
