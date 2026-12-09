// Every path below `/`; `index.ts` answers `/` itself.
import { catchAll } from "./_catch-all.ts";

export const GET = catchAll;
export const POST = catchAll;
export const PUT = catchAll;
export const DELETE = catchAll;
export const PATCH = catchAll;
