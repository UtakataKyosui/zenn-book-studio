export interface RepositoryLint {
  markdownlint: boolean;
  textlint: boolean;
}

export const maxLintManifestBytes = 128 * 1024;

/** Detect declared tools without loading or executing repository code. */
export function repositoryLint(manifest: string | null): RepositoryLint {
  const disabled = { markdownlint: false, textlint: false };
  if (manifest === null || new TextEncoder().encode(manifest).length > maxLintManifestBytes)
    return disabled;
  try {
    const data: unknown = JSON.parse(manifest);
    if (!data || typeof data !== "object" || Array.isArray(data)) return disabled;
    const groups = ["dependencies", "devDependencies", "optionalDependencies"]
      .map((name) => (data as Record<string, unknown>)[name])
      .filter(
        (group): group is Record<string, unknown> =>
          !!group && typeof group === "object" && !Array.isArray(group),
      );
    const has = (name: string) =>
      groups.some(
        (group) =>
          Object.hasOwn(group, name) &&
          typeof group[name] === "string" &&
          group[name].trim().length > 0,
      );
    return {
      markdownlint: ["markdownlint", "markdownlint-cli", "markdownlint-cli2"].some(has),
      textlint: has("textlint"),
    };
  } catch {
    return disabled;
  }
}
