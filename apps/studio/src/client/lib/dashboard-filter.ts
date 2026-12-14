export type DashboardFilters = {
  publication: string;
  articleType: string;
  /** "all" | "work" (has publication_name) | "personal" (has none). Articles only. */
  workScope: string;
  topics: readonly string[];
};

/**
 * How many conditions narrow the list now. Each selected topic counts on its own because each one
 * narrows further. The article type and work scope only apply to articles, so they are ignored for books.
 */
export function countActiveFilters(kind: string, filters: DashboardFilters): number {
  return (
    (filters.publication !== "all" ? 1 : 0) +
    (kind === "記事" && filters.articleType ? 1 : 0) +
    (kind === "記事" && filters.workScope !== "all" ? 1 : 0) +
    filters.topics.length
  );
}
