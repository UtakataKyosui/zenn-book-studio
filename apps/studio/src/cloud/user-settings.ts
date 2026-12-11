import { GetUserSettingsResponse, UpdateUserSettingsBody } from "../shared/user-settings.ts";
import { decode } from "../shared/validate.ts";
import type { CloudEnv, Session } from "./auth.ts";
import { body, json, text } from "./api/common.ts";
import type { PrivateHandler } from "./api/handler.ts";
import { HttpError } from "./github.ts";

/** Bumped when the stored shape changes, so old entries are never read as the new one. */
const keyPrefix = "settings:v1:";

function store(env: CloudEnv) {
  if (!env.SETTINGS_KV) throw new HttpError(503, "このサーバーには設定の保存先がありません");
  return env.SETTINGS_KV;
}

function keyOf(session: Session) {
  if (!session.userId)
    throw new HttpError(409, "設定を保存するには GitHub に再ログインしてください");
  return keyPrefix + session.userId;
}

/** Reads and writes the signed-in user's settings. Every user has one key, and only their own. */
export const userSettings: PrivateHandler = async (request, env, session) => {
  const key = keyOf(session);
  if (request.method === "GET") {
    const stored = await store(env).get(key, "json");
    // A stored value that no longer fits the schema is treated as not saved yet.
    const parsed = GetUserSettingsResponse.safeParse({ settings: stored });
    return json(parsed.success ? parsed.data : { settings: null });
  }
  if (request.method === "PUT") {
    const { settings } = decode(
      UpdateUserSettingsBody,
      await body(request),
      () => new HttpError(400, "設定の形式が正しくありません。項目の数と長さを確認してください"),
    );
    const kv = store(env);
    try {
      await kv.put(key, JSON.stringify(settings));
    } catch {
      // KV refuses a second write to the same key within a second.
      throw new HttpError(503, "設定を保存できませんでした。少し待ってからもう一度お試しください");
    }
    return json({ settings });
  }
  return text("Method not allowed", 405);
};
