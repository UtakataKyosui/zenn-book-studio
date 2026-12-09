/**
 * The handler of the routes no other file answers: the web app's files and the endpoints that have
 * not moved to their own route files yet. `middleware/01.worker.ts` has already run the checks in
 * front of it.
 */
import { defineHandler } from "void";
import type { CloudEnv } from "../src/cloud/auth.ts";
import "../src/cloud/route-context.ts";
import { errorResponse, route } from "../src/cloud/worker.ts";

export const catchAll = defineHandler(async (c) => {
  const fail = (error: unknown) => {
    c.set("failure", error);
    return errorResponse(error);
  };
  try {
    return await route(c.req.raw, c.env as unknown as CloudEnv, c.get("githubSession"), fail);
  } catch (error) {
    return fail(error);
  }
});
