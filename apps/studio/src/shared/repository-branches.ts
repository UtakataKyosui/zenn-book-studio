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
