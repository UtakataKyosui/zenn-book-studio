import { parseDocument } from "@utakatakyosui/zenn-book-core/config";

/** Publication settings keyed by article path or book config path. Unreadable settings are omitted. */
export async function publicationStatus(
  files: string[],
  read: (id: string) => string | Promise<string>,
): Promise<Record<string, boolean>> {
  return (await libraryMetadata(files, read)).publicationStatus;
}

function publishedAtOf(value: unknown): string | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export async function libraryMetadata(
  files: string[],
  read: (id: string) => string | Promise<string>,
) {
  type Metadata = {
    published?: boolean;
    type?: string;
    publicationName?: string;
    topics: string[];
    publishedAt?: string;
  };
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
            publication_name?: unknown;
            topics?: unknown;
            published_at?: unknown;
          } | null;
          return [
            id,
            {
              published: typeof value?.published === "boolean" ? value.published : undefined,
              type: typeof value?.type === "string" ? value.type : undefined,
              publishedAt: publishedAtOf(value?.published_at),
              publicationName:
                typeof value?.publication_name === "string" && value.publication_name.trim()
                  ? value.publication_name.trim()
                  : undefined,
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
