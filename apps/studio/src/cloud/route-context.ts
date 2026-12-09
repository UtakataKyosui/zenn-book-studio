import type { Session } from "./auth.ts";

declare module "void" {
  interface CloudContextVariables {
    /** The signed-in user the middleware read from the cookie; `null` when there is none. */
    githubSession: Session | null;
    /** What a route failed with, for the middleware to log. */
    failure: unknown;
  }
}
