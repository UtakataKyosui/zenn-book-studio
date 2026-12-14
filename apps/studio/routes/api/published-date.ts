import { getPublishedDate } from "../../src/cloud/api/account.ts";
import { privateRoute } from "../_private.ts";

export const GET = privateRoute(getPublishedDate);
