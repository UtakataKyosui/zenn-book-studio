/** Unique topics across manuscripts, sorted for the filter's candidate list. */
export function collectTopics(topicLists: readonly (readonly string[])[]): string[] {
  return [...new Set(topicLists.flat())].sort((a, b) => a.localeCompare(b));
}

/**
 * Whether a manuscript carries every selected topic. Each added topic narrows the list (AND),
 * so a reader can keep adding topics until only the intended manuscripts remain.
 */
export function matchesTopics(
  manuscriptTopics: readonly string[] | undefined,
  selected: readonly string[],
): boolean {
  return selected.every((topic) => manuscriptTopics?.includes(topic) ?? false);
}

/** Splits topics into the ones a card shows and the rest folded into "+N". */
export function summarizeTopics(
  topics: readonly string[] | undefined,
  limit: number,
): { shown: string[]; hidden: string[] } {
  const all = topics ?? [];
  return { shown: all.slice(0, limit), hidden: all.slice(limit) };
}
