/** Splits topics into the ones a card shows and the rest folded into "+N". */
export function summarizeTopics(
  topics: readonly string[] | undefined,
  limit: number,
): { shown: string[]; hidden: string[] } {
  const all = topics ?? [];
  return { shown: all.slice(0, limit), hidden: all.slice(limit) };
}
