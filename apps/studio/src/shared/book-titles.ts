import { parseDocument } from "@utakatakyosui/zenn-book-core/config";

/** Maps each book slug to the title in its config.yaml. Books whose title cannot be read are omitted. */
export async function bookTitles(
  files: string[],
  read: (id: string) => string | Promise<string>,
): Promise<Record<string, string>> {
  const configs = files.filter((id) => /^books\/[^/]+\/config\.yaml$/.test(id));
  const entries = await Promise.all(
    configs.map(async (id) => {
      try {
        const title = (parseDocument(await read(id)).toJS() as { title?: unknown } | null)?.title;
        return typeof title === "string" && title.trim() ? [id.split("/")[1]!, title.trim()] : null;
      } catch {
        return null;
      }
    }),
  );
  return Object.fromEntries(entries.filter((e) => e !== null));
}
