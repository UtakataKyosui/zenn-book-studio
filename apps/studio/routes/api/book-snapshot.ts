import { getBookSnapshot } from "../../src/cloud/api/library.ts";
import { privateRoute } from "../_private.ts";

export const GET = privateRoute(getBookSnapshot);
