import { writingAssist } from "../../src/cloud/api/writing.ts";
import { privateRoute } from "../_private.ts";

export const POST = privateRoute(writingAssist);
