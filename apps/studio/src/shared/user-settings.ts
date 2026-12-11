import type { z } from "zod";
import { GetUserSettingsResponse, UpdateUserSettingsBody } from "./api.zod.ts";

export { GetUserSettingsResponse, UpdateUserSettingsBody };

/** The schema of one user's settings, as stored. */
export const UserSettingsSchema = UpdateUserSettingsBody.shape.settings;

/**
 * The writing settings that follow a signed-in user from one browser to another. The Worker stores
 * them in KV under the GitHub user ID; the local CLI keeps them in the browser only.
 * `notationRules` are lines of `揺れた表記 → 使う表記`, as `formatNotationRules` writes them.
 */
export type UserSettings = z.output<typeof UpdateUserSettingsBody>["settings"];
