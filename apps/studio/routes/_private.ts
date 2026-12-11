/** Wraps an endpoint for the signed-in user as a route handler. */
import { defineHandler, type CloudContext } from "void";
import type { CloudEnv } from "../src/cloud/auth.ts";
import type { PrivateHandler } from "../src/cloud/api/handler.ts";
import { runPrivate } from "../src/cloud/api/private.ts";
import "../src/cloud/route-context.ts";
import { errorResponse } from "../src/cloud/worker.ts";

/**
 * Runs `handler` for the signed-in user: 401 without a session, a renewed GitHub token and cookie
 * when it is about to expire, and the app's text/plain error responses.
 */
export async function forSignedInUser(c: CloudContext, handler: PrivateHandler) {
  const fail = (error: unknown) => {
    c.set("failure", error);
    return errorResponse(error);
  };
  try {
    return await runPrivate(
      c.req.raw,
      c.env as unknown as CloudEnv,
      c.get("githubSession"),
      handler,
      fail,
    );
  } catch (error) {
    return fail(error);
  }
}

export const privateRoute = (handler: PrivateHandler) =>
  defineHandler((c) => forSignedInUser(c, handler));
