import { cookie, cookieValue, encode, seal, unseal, type CloudEnv, type Session } from "./auth.ts";

const authorizeUrl = "https://dash.cloudflare.com/oauth2/auth";
const tokenUrl = "https://dash.cloudflare.com/oauth2/token";
const accountsUrl = "https://api.cloudflare.com/client/v4/accounts?per_page=50";
const stateCookie = "__Host-studio-cloudflare-oauth";
const maxTokenSeconds = 3600;
const encoder = new TextEncoder();

const doneHtml = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cloudflare にログインしました</title><body style="font:16px/1.8 system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1 style="font-size:1.25rem">Cloudflare にログインしました</h1><p>このタブを閉じて、元の画面に戻ってください。</p></body></html>`;

export const cloudflareCookie = (userId: number) => "__Host-studio-cloudflare-" + userId;

export interface CloudflareLogin {
  accessToken: string;
  accountId: string;
}

/** ai.read runs Workers AI, aig.run goes through AI Gateway, and account-settings.read lets the account ID be looked up. */
const defaultScopes = "ai.read aig.run account-settings.read";

/** Sign in with Cloudflare is offered only once the OAuth client and its secret are set. */
export function cloudflareLoginConfigured(env: CloudEnv) {
  return !!(env.CLOUDFLARE_CLIENT_ID && env.CLOUDFLARE_CLIENT_SECRET);
}

/** The Workers AI credentials the writer signed in with, or null when they are absent or expired. */
export async function readCloudflareLogin(
  request: Request,
  env: CloudEnv,
  session: Session,
): Promise<CloudflareLogin | null> {
  if (!session.userId) return null;
  const name = cloudflareCookie(session.userId);
  const value = cookieValue(request, name);
  if (!value) return null;
  const saved = await unseal<CloudflareLogin>(value, env.SESSION_SECRET, name);
  return saved?.accessToken && saved.accountId ? saved : null;
}

async function pkce() {
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = encode(
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))),
  );
  return { verifier, challenge };
}

/** `/auth/cloudflare/*`: the writer links their own Cloudflare account, for Workers AI in the AI writing assist. */
export async function cloudflareRoute(
  request: Request,
  env: CloudEnv,
  session: Session | null,
): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/auth/cloudflare/")) return null;
  if (!cloudflareLoginConfigured(env)) return new Response("Not found", { status: 404 });
  if (!session?.userId) return new Response("GitHub にログインしてください", { status: 401 });
  const redirect = env.APP_ORIGIN + "/auth/cloudflare/callback";
  if (url.pathname === "/auth/cloudflare/login" && request.method === "GET") {
    const state = encode(crypto.getRandomValues(new Uint8Array(32)));
    const { verifier, challenge } = await pkce();
    const target = new URL(authorizeUrl);
    target.search = new URLSearchParams({
      response_type: "code",
      client_id: env.CLOUDFLARE_CLIENT_ID!,
      redirect_uri: redirect,
      scope: env.CLOUDFLARE_OAUTH_SCOPES?.trim() || defaultScopes,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();
    const value = await seal(
      { state, verifier, userId: session.userId, expires: Date.now() + 600_000 },
      env.SESSION_SECRET,
      stateCookie,
    );
    return new Response(null, {
      status: 302,
      headers: { Location: target.href, "Set-Cookie": cookie(stateCookie, value, 600) },
    });
  }
  if (url.pathname === "/auth/cloudflare/callback" && request.method === "GET") {
    const state = await unseal<{ state: string; verifier: string; userId: number }>(
      cookieValue(request, stateCookie),
      env.SESSION_SECRET,
      stateCookie,
    );
    const code = url.searchParams.get("code");
    if (
      !state ||
      state.userId !== session.userId ||
      url.searchParams.get("state") !== state.state ||
      !code
    )
      return new Response("Cloudflare へのログインをやり直してください", { status: 400 });
    const response = await fetch(tokenUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        Authorization:
          "Basic " +
          btoa(
            Array.from(
              encoder.encode(env.CLOUDFLARE_CLIENT_ID + ":" + env.CLOUDFLARE_CLIENT_SECRET),
              (n) => String.fromCharCode(n),
            ).join(""),
          ),
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirect,
        code_verifier: state.verifier,
      }),
    });
    const data = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!response.ok || !data.access_token) throw Error("Cloudflareの認証に失敗しました");
    const accounts = await fetch(accountsUrl, {
      headers: { Authorization: "Bearer " + data.access_token, Accept: "application/json" },
    });
    const accountId = accounts.ok
      ? ((await accounts.json().catch(() => null)) as { result?: { id?: string }[] } | null)
          ?.result?.[0]?.id
      : undefined;
    if (!accountId) throw Error("Cloudflareのアカウントを取得できませんでした");
    const seconds = Math.min(data.expires_in ?? maxTokenSeconds, maxTokenSeconds);
    const name = cloudflareCookie(session.userId);
    // The login runs in a second tab so the manuscript being edited is not lost.
    const headers = new Headers({ "Content-Type": "text/html; charset=utf-8" });
    headers.append(
      "Set-Cookie",
      cookie(
        name,
        await seal(
          { accessToken: data.access_token, accountId, expires: Date.now() + seconds * 1000 },
          env.SESSION_SECRET,
          name,
        ),
        seconds,
      ),
    );
    headers.append("Set-Cookie", cookie(stateCookie, "", 0));
    return new Response(doneHtml, { headers });
  }
  if (url.pathname === "/auth/cloudflare/logout" && request.method === "POST")
    return new Response(null, {
      status: 204,
      headers: { "Set-Cookie": cookie(cloudflareCookie(session.userId), "", 0) },
    });
  return new Response("Not found", { status: 404 });
}
