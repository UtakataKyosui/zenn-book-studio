import { defineHandler } from "void";
import { json } from "../../src/cloud/api/common.ts";
import { readUserSettings, writeUserSettings } from "../../src/cloud/user-settings.ts";
import { UpdateUserSettingsBody } from "../../src/shared/user-settings.ts";
import { forSignedInUser } from "../_private.ts";

/** The writing settings the signed-in user saved on the server; `settings` is null before the first save. */
export const GET = defineHandler((c) =>
  forSignedInUser(c, async (_request, _env, session) =>
    json({ settings: await readUserSettings(session) }),
  ),
);

// Void checks the body against the schema and answers 400 itself. The same schema types the
// request at the call site of Void's typed fetch.
export const PUT = defineHandler.withValidator({ body: UpdateUserSettingsBody })((c, { body }) =>
  forSignedInUser(c, async (_request, _env, session) => {
    await writeUserSettings(session, body.settings);
    return json({ settings: body.settings });
  }),
);
