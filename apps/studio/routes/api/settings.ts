import { userSettings } from "../../src/cloud/user-settings.ts";
import { privateRoute } from "../_private.ts";

const handler = privateRoute(userSettings);

// The handler answers other methods with 405.
export const GET = handler;
export const PUT = handler;
