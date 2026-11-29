import type { z } from "zod";

/**
 * Parses `value` with a generated API schema. Zod's own messages are English and name internal
 * fields, so callers supply the error shown to the user instead.
 */
export function decode<T extends z.ZodType>(schema: T, value: unknown, invalid: () => Error) {
  const result = schema.safeParse(value);
  if (!result.success) throw invalid();
  return result.data as z.output<T>;
}
