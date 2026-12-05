import type { CloudEnv, Session } from "./auth.ts";

/** Whether the session's GitHub user id is in `WORKERS_AI_ALLOWED_USER_IDS`. Unset or empty allows no one. */
export function workersAiAllowed(env: CloudEnv, session: Session) {
  if (!env.AI || session.userId === undefined) return false;
  return (env.WORKERS_AI_ALLOWED_USER_IDS ?? "")
    .split(",")
    .some((id) => id.trim() === String(session.userId));
}

/** Counts one request against the user's allowance. Without the binding, nothing is limited. */
export async function workersAiWithinLimit(env: CloudEnv, session: Session) {
  if (!env.WORKERS_AI_LIMITER || session.userId === undefined) return true;
  return (await env.WORKERS_AI_LIMITER.limit({ key: String(session.userId) })).success;
}
