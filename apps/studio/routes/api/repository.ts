import { selectRepository } from "../../src/cloud/api/account.ts";
import { privateRoute } from "../_private.ts";

export const PUT = privateRoute(selectRepository);
