/** Wraps an endpoint for the signed-in user as a route handler. */
import { defineHandler } from "void";
import type { CloudEnv } from "../src/cloud/auth.ts";
import type { PrivateHandler } from "../src/cloud/api/handler.ts";
import { runPrivate } from "../src/cloud/api/private.ts";
import "../src/cloud/route-context.ts";
import { errorResponse } from "../src/cloud/worker.ts";

export const privateRoute = (handler: PrivateHandler) =>
  defineHandler(async (c) => {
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
  });
