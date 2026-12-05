export interface CloudEnv {
  APP_ORIGIN: string;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  SESSION_SECRET: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** The Workers AI binding. Without it, the Workers AI models are unavailable. */
  AI?: object;
  /** Comma-separated GitHub user ids allowed to use Workers AI, whose cost the deployer pays. Unset allows no one. */
  WORKERS_AI_ALLOWED_USER_IDS?: string;
  /** A per-user limit on Workers AI requests, approximate and counted per Cloudflare location. */
  WORKERS_AI_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

export interface Session {
  token: string;
  login: string;
  userId?: number;
  repo?: string;
  branch?: string;
  expires: number;
}

const encoder = new TextEncoder();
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
      scope: "repo offline_access",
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
    const response = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code: url.searchParams.get("code"),
        redirect_uri: redirect,
        code_verifier: state.verifier,
      }),
    });
    const data = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!response.ok || !data.access_token) throw Error("GitHubの認証に失敗しました");
    const userResponse = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: "Bearer " + data.access_token,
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
          token: data.access_token,
          login: user.login,
          userId: user.id,
          expires: Date.now() + Math.min(data.expires_in ?? 28800, 28800) * 1000,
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
