import { defineHandler } from "void";
import { json } from "../../src/cloud/api/common.ts";
import { HttpError } from "../../src/cloud/github.ts";
import { readUserSettings, writeUserSettings } from "../../src/cloud/user-settings.ts";
import { UpdateUserSettingsBody } from "../../src/shared/user-settings.ts";
import { forSignedInUser } from "../_private.ts";

// Cookies are shared across tabs, but an editor still holds the account it opened with.
function checkAccount(request: Request, userId?: number) {
  if (!userId || request.headers.get("X-Studio-User-Id") !== String(userId))
    throw new HttpError(409, "ログイン中のアカウントを確認し、設定を開き直してください");
}

/** The writing settings the signed-in user saved on the server; `settings` is null before the first save. */
export const GET = defineHandler((c) =>
  forSignedInUser(c, async (request, _env, session) => {
    checkAccount(request, session.userId);
    return json({ settings: await readUserSettings(session) });
  }),
);

// Void checks the body against the schema and answers 400 itself. The same schema types the
// request at the call site of Void's typed fetch.
export const PUT = defineHandler.withValidator({ body: UpdateUserSettingsBody })((c, { body }) =>
  forSignedInUser(c, async (request, _env, session) => {
    checkAccount(request, session.userId);
    await writeUserSettings(session, body.settings);
    return json({ settings: body.settings });
  }),
);
