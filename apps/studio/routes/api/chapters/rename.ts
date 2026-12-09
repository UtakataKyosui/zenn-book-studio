import { renameChapter } from "../../../src/cloud/api/write.ts";
import { privateRoute } from "../../_private.ts";

export const POST = privateRoute(renameChapter);
