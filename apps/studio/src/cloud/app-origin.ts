function validOrigin(origin: string | undefined) {
  try {
    return !!origin && origin.startsWith("https://") && new URL(origin).origin === origin;
  } catch {
    return false;
  }
}

/**
 * Refuses a request unless `APP_ORIGIN` is a valid HTTPS origin and the request is addressed to it.
 * Preview deployment hostnames never share production OAuth credentials or repository access.
 * Returns null when the request may continue.
 */
export function appOriginResponse(request: Request, env: { APP_ORIGIN: string }) {
  const text = (body: string, status: number) =>
    new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  if (!validOrigin(env.APP_ORIGIN))
    return text("APP_ORIGINに公開先のHTTPSオリジンを設定してください", 503);
  if (new URL(request.url).origin !== env.APP_ORIGIN)
    return text("このホストではオンラインCMSを利用できません", 403);
  return null;
}
