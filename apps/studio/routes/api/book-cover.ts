import { updateBookCover } from "../../src/cloud/api/write.ts";
import { privateRoute } from "../_private.ts";

export const PUT = privateRoute(updateBookCover);
