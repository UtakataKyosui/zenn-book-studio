import { refreshSession, sessionCookie, type CloudEnv, type Session } from "../auth.ts";
import { workspaceChanged, workspaceHeader, workspaceId } from "../../shared/workspace.ts";
import { text } from "./common.ts";
import type { PrivateHandler } from "./handler.ts";

/**
 * Runs an endpoint for the signed-in user: refreshes the GitHub token when it is about to expire,
 * and sends the renewed session cookie along unless the endpoint set one itself.
 */
export async function runPrivate(
  request: Request,
  env: CloudEnv,
  session: Session | null,
  handler: PrivateHandler,
  fail: (error: unknown) => Response,
): Promise<Response> {
  if (!session) return text("GitHubにログインしてください", 401);
  const expected = request.headers.get(workspaceHeader);
  if (expected !== null && expected !== workspaceId(session)) return text(workspaceChanged, 409);
  const fresh = await refreshSession(session, env);
  if (!fresh) return text("GitHubの認証が切れています。再ログインしてください", 401);
  const response = await handler(request, env, fresh.session).catch(fail);
  if (
    !fresh.cookie ||
    response.headers.getSetCookie().some((value) => value.startsWith(sessionCookie + "="))
  )
    return response;
  const renewed = new Response(response.body, response);
  renewed.headers.append("Set-Cookie", fresh.cookie);
  return renewed;
}
