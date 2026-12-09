import { getSource } from "../../src/cloud/api/library.ts";
import { putSource } from "../../src/cloud/api/write.ts";
import { privateRoute } from "../_private.ts";

export const GET = privateRoute(getSource);
export const PUT = privateRoute(putSource);
