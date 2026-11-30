export function validRepository(value: string) {
  return (
    /^[a-zA-Z0-9-]+\/[a-zA-Z0-9._-]+$/.test(value) && ![".", ".."].includes(value.split("/")[1])
  );
}

/** The branch portion of a Git ref; never a command-line option or ref expression. */
export function validBranch(value: string) {
  return (
    value.length > 0 &&
    value.length <= 200 &&
    value !== "@" &&
    value !== "HEAD" &&
    !value.startsWith("-") &&
    !value.endsWith(".") &&
    !value.includes("..") &&
    !value.includes("@{") &&
    !Array.from(value).some(
      (character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127,
    ) &&
    !/[~^:?*[\\]/.test(value) &&
    value.split("/").every((part) => !!part && !part.startsWith(".") && !part.endsWith(".lock"))
  );
}

/** Kinds a new branch can start with, so branch names follow one convention. */
export const branchPrefixes = [
  { prefix: "article/", label: "記事（article/）" },
  { prefix: "book/", label: "本（book/）" },
] as const;

/** Whether `value` is a valid branch name under one of {@link branchPrefixes}, with text after it. */
export function validNewBranch(value: string) {
  return (
    branchPrefixes.some(({ prefix }) => value.startsWith(prefix) && value.length > prefix.length) &&
    validBranch(value)
  );
}

export const newBranchRule =
  "新しいブランチ名は article/ か book/ で始め、続けて英数字・ハイフン・スラッシュなどで名前を付けてください";

export function branchPage(value: unknown, page: number) {
  if (
    !Array.isArray(value) ||
    value.some((entry) => !entry || typeof entry !== "object" || typeof entry.name !== "string")
  )
    throw Error("GitHubのブランチ一覧の形式が正しくありません。再読み込みしてください");
  return {
    // Names the picker cannot open safely are left out; they can still be typed by hand.
    branches: value.map((entry) => entry.name as string).filter(validBranch),
    nextPage: value.length === 100 ? page + 1 : null,
  };
}
