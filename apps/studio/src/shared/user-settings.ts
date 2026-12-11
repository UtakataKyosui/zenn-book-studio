import * as zod from "zod";

/** One term or one notation rule is one line of text. */
export const maxSettingLines = 200;
export const maxSettingLineLength = 200;

const lines = zod.array(zod.string().min(1).max(maxSettingLineLength)).max(maxSettingLines);

/**
 * The writing settings that follow a signed-in user from one browser to another. The Worker stores
 * them in KV under the GitHub user ID; the local CLI keeps them in the browser only.
 */
export const UserSettings = zod.object({
  wrapTerms: lines,
  /** Lines of `揺れた表記 → 使う表記`, as `formatNotationRules` writes them. */
  notationRules: lines,
  autofixOnSave: zod.boolean(),
  saveCheckOnSave: zod.boolean(),
  aiCheckOnSave: zod.boolean(),
});
export type UserSettings = zod.output<typeof UserSettings>;

/** `settings` is `null` until the user saves them for the first time. */
export const GetUserSettingsResponse = zod.object({ settings: UserSettings.nullable() });
export const UpdateUserSettingsBody = zod.object({ settings: UserSettings });
