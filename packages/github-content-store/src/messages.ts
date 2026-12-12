/** Every message the package puts in an {@link HttpError}. Override any of them with the `messages` option. */
export interface Messages {
  network: string;
  payload: string;
  unauthorized: string;
  rateLimited: string;
  forbidden: string;
  notFound: string;
  conflict: string;
  upstream: string;
  repositoryTooLarge: string;
  fileNotFound: string;
  fileTooLarge: string;
  invalidPath: string;
  deleteNeedsOriginal: string;
  /** The file changed on GitHub after the caller read it. */
  stale: string;
  noChanges: string;
  tooManyChanges: string;
  duplicatePath: string;
  nothingChanged: string;
  invalidTitle: string;
  bodyTooLong: string;
  commitMessageTooLong: string;
  pullRequestPermission: string;
  branchForbidden: (prefix: string) => string;
  invalidPullNumber: string;
  pullNotFound: string;
  pullClosed: string;
  pullBranchOnly: (prefix: string) => string;
  pullFork: string;
  pullBaseOnly: (base: string) => string;
  /** The branch exists but the pull request could not be opened. */
  pullFailed: (reason: string, branch: string) => string;
  createCommitMessage: (title: string) => string;
  appendCommitMessage: string;
}

export const defaultMessages: Messages = {
  network: "Could not reach GitHub. Wait a moment and reload.",
  payload: "Could not read GitHub's response. Reload and try again.",
  unauthorized: "The GitHub login has expired. Sign in again.",
  rateLimited: "The GitHub API rate limit was reached. Wait a moment and reload.",
  forbidden: "GitHub denied access. Check the app's permissions and the organization's approval.",
  notFound: "The repository, branch or file was not found.",
  conflict:
    "The update conflicted with a change on GitHub. Reload and try again (also check branch protection).",
  upstream: "The GitHub API returned an error. Wait a moment and reload.",
  repositoryTooLarge: "The repository is too large.",
  fileNotFound: "The file was not found.",
  fileTooLarge: "The file is too large.",
  invalidPath: "The file path is not allowed.",
  deleteNeedsOriginal: "The original content is required to delete a file.",
  stale: "The file was updated on GitHub. Reload and try again.",
  noChanges: "Specify the files to change.",
  tooManyChanges: "Too many files to change.",
  duplicatePath: "The same file is specified more than once.",
  nothingChanged: "There is nothing to change.",
  invalidTitle: "The pull request title must be 1 to 256 characters.",
  bodyTooLong: "The pull request description is too long.",
  commitMessageTooLong: "The commit message is too long.",
  pullRequestPermission:
    "Approve the GitHub App's Pull requests permission (Read and write) in GitHub's installed apps settings.",
  branchForbidden: (prefix) =>
    `The branch could not be created. The GitHub App's Contents permission (Read and write) is not approved, or a ruleset forbids creating branches that start with ${prefix}.`,
  invalidPullNumber: "The pull request number is not valid.",
  pullNotFound: "The pull request was not found.",
  pullClosed: "The pull request is already closed.",
  pullBranchOnly: (prefix) =>
    `Only pull requests from branches starting with ${prefix} can be updated.`,
  pullFork: "Pull requests from forks cannot be updated.",
  pullBaseOnly: (base) => `Only pull requests whose base is ${base} can be updated.`,
  pullFailed: (reason, branch) =>
    `${reason} (branch ${branch} was created, but no pull request was opened)`,
  createCommitMessage: (title) => title,
  appendCommitMessage: "update files",
};
