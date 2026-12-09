import { writingKeys } from "../../src/cloud/api/account.ts";
import { privateRoute } from "../_private.ts";

const handler = privateRoute(writingKeys);

// The handler answers other methods with 405.
export const GET = handler;
export const PUT = handler;
export const POST = handler;
export const DELETE = handler;
export const PATCH = handler;
