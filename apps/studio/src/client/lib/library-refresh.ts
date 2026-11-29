/**
 * Whether saving changed anything the dashboard library lists: the file set,
 * or the titles and settings read from article frontmatter and book config.yaml.
 */
export function savedLibraryChange(saved: {
  id: string;
  createdFile: boolean;
  createdPrintSettings: boolean;
}): boolean {
  return (
    saved.createdFile ||
    saved.createdPrintSettings ||
    saved.id.startsWith("articles/") ||
    saved.id.endsWith("/config.yaml")
  );
}
