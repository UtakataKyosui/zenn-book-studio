// `/`, which the catch-all route `[...path].ts` does not match.
import { catchAll } from "./_catch-all.ts";

export const GET = catchAll;
