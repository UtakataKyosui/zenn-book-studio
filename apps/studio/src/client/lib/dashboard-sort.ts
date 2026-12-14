export const SORT_PRESETS = {
  added: "追加順",
  published: "公開順",
} as const;

export type SortPreset = keyof typeof SORT_PRESETS;

export const DEFAULT_SORT: SortPreset = "added";

function time(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value.includes("T") ? value : value.replace(" ", "T"));
  return Number.isNaN(parsed) ? undefined : parsed;
}

/**
 * Orders entries without mutating the input. "added" keeps the library's order. "published" puts
 * the most recently published first; entries without a usable `published_at` follow, in their
 * original order.
 */
export function sortEntries<T extends { id: string }>(
  entries: readonly T[],
  preset: SortPreset,
  publishedAt: (id: string) => string | undefined,
): T[] {
  if (preset === "added") return [...entries];
  return entries
    .map((entry, index) => ({ entry, index, at: time(publishedAt(entry.id)) }))
    .sort((a, b) => {
      if (a.at === undefined && b.at === undefined) return a.index - b.index;
      if (a.at === undefined) return 1;
      if (b.at === undefined) return -1;
      return b.at - a.at || a.index - b.index;
    })
    .map(({ entry }) => entry);
}
