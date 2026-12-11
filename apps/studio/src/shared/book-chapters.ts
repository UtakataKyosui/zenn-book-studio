import {
  listedChapters,
  orderedBookChapters,
  parseBookConfig,
} from "@utakatakyosui/zenn-book-core/config";

/** Lists chapters in reading order, leaving unlisted drafts available in the editor. */
export async function orderLibraryFiles(
  files: string[],
  read: (id: string) => string | Promise<string>,
) {
  const groups = new Map<string, string[]>();
  for (const id of files) {
    const dir = id.slice(0, id.lastIndexOf("/") + 1);
    const group = groups.get(dir);
    if (group) group.push(id);
    else groups.set(dir, [id]);
  }
  const ordered = await Promise.all(
    [...groups].map(async ([dir, group]) => {
      const configId = dir + "config.yaml";
      if (!dir.startsWith("books/") || !group.includes(configId)) return group;
      try {
        const source = await read(configId);
        // An invalid config still lists its chapters in the order they are written.
        let chapters: string[];
        try {
          ({ chapters } = parseBookConfig(source));
        } catch {
          chapters = listedChapters(source);
        }
        const available = new Set(group);
        const order = orderedBookChapters(dir, chapters, group)
          .map(({ id }) => id)
          .filter((id) => available.delete(id));
        return [
          ...group.filter((id) => id.endsWith(".yaml")),
          ...order,
          ...group.filter((id) => !id.endsWith(".yaml") && available.has(id)),
        ];
      } catch {
        return group;
      }
    }),
  );
  return ordered.flat();
}
