import { parseDocument } from "@utakatakyosui/zenn-book-core/config";
import { articleBranchKey } from "./article-branch.ts";

/** Publication settings keyed by article path or book config path. Unreadable settings are omitted. */
export async function publicationStatus(
  files: string[],
  read: (id: string) => string | Promise<string>,
): Promise<Record<string, boolean>> {
  return (await libraryMetadata(files, read)).publicationStatus;
}

export async function libraryMetadata(
  files: string[],
  read: (id: string) => string | Promise<string>,
) {
  type Metadata = { published?: boolean; type?: string; topics: string[]; branch?: string };
  const entries = await Promise.all(
    files
      .filter((id) => /^(?:articles\/[^/]+\.md|books\/[^/]+\/config\.yaml)$/.test(id))
      .map(async (id): Promise<[string, Metadata] | null> => {
        try {
          const source = await read(id);
          const yaml = id.startsWith("articles/")
            ? /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source)?.[1]
            : source;
          if (yaml === undefined) return null;
          const document = parseDocument(yaml);
          if (document.errors.length) return null;
          const value = document.toJS() as {
            published?: unknown;
            type?: unknown;
            topics?: unknown;
            [articleBranchKey]?: unknown;
          } | null;
          const branch = id.startsWith("articles/") ? value?.[articleBranchKey] : undefined;
          return [
            id,
            {
              published: typeof value?.published === "boolean" ? value.published : undefined,
              type: typeof value?.type === "string" ? value.type : undefined,
              topics: Array.isArray(value?.topics)
                ? [
                    ...new Set(
                      value.topics.filter(
                        (topic): topic is string =>
                          typeof topic === "string" && topic.trim().length > 0,
                      ),
                    ),
                  ]
                : [],
              ...(typeof branch === "string" && branch.trim() ? { branch: branch.trim() } : {}),
            },
          ];
        } catch {
          return null;
        }
      }),
  );
  const metadata = entries.filter((entry) => entry !== null);
  return {
    manuscriptMetadata: Object.fromEntries(metadata),
    publicationStatus: Object.fromEntries(
      metadata.flatMap(([id, value]) =>
        typeof value.published === "boolean" ? [[id, value.published]] : [],
      ),
    ) as Record<string, boolean>,
  };
}
