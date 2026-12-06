export type DashboardFilters = {
  publication: string;
  articleType: string;
  topics: readonly string[];
};

/**
 * How many conditions narrow the list now. Each selected topic counts on its own because each one
 * narrows further. The article type only applies to articles, so it is ignored for books.
 */
export function countActiveFilters(kind: string, filters: DashboardFilters): number {
  return (
    (filters.publication !== "all" ? 1 : 0) +
    (kind === "記事" && filters.articleType ? 1 : 0) +
    filters.topics.length
  );
}
