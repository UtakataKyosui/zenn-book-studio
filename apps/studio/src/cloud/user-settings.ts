import { kv } from "void/kv";
import { UserSettingsSchema, type UserSettings } from "../shared/user-settings.ts";
import type { Session } from "./auth.ts";
import { HttpError } from "./github.ts";

/**
 * One entry per GitHub user ID in the app's KV namespace (`inference.bindings.kv` in
 * void.config.ts). The prefix carries a version, so an entry of an older shape is never read as
 * the current one.
 */
const settings = kv.map<UserSettings>("settings:v1");

function userIdOf(session: Session) {
  if (!session.userId)
    throw new HttpError(409, "設定を保存するには GitHub に再ログインしてください");
  return String(session.userId);
}

/** The user's saved settings, or `null` before the first save. */
export async function readUserSettings(session: Session) {
  const stored = await settings.get(userIdOf(session));
  // An entry that no longer fits the schema is treated as not saved yet.
  const parsed = UserSettingsSchema.safeParse(stored);
  return parsed.success ? parsed.data : null;
}

export async function writeUserSettings(session: Session, value: UserSettings) {
  const userId = userIdOf(session);
  try {
    await settings.put(userId, value);
  } catch {
    // KV refuses a second write to the same key within a second.
    throw new HttpError(503, "設定を保存できませんでした。少し待ってからもう一度お試しください");
  }
}
