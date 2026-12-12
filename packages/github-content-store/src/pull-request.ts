/**
 * Writes that stop at a pull request.
 *
 * - Nothing is pushed to the base branch. A write is one commit on a new branch that starts with
 *   {@link PullRequestOptions.branchPrefix}, plus a pull request from that branch.
 * - Only open pull requests of the repository itself whose head starts with the prefix can be
 *   appended to. Pull requests from forks are refused. Passing `baseBranch` narrows this to pull
 *   requests whose base is that branch.
 * - Conflicts are found by comparing the content the caller read (`original`) with the content
 *   just before the write, and fail with a 409. The ref is updated without `force`.
 * - A 403 from the pull request endpoints is replaced by a message that asks for the permission.
 *
 * `token`, `repo` and `baseBranch` come from the caller's own session, never from tool input.
 */
import { HttpError } from "./errors.ts";
import { defaultMessages, type Messages } from "./messages.ts";
import { defaultMaxFileBytes, GithubStore, refPath } from "./store.ts";
import type { FileChange, Snapshot } from "./types.ts";

const maxTitleLength = 256;
const maxBodyLength = 65_536;
const maxChanges = 100;
const idAlphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
const branchAttempts = 4;

export interface PullRequestOptions {
  token: string;
  /** `owner/name`. */
  repo: string;
  /** Branches created for pull requests start with this, e.g. `bot/`. It should end with a `/`. */
  branchPrefix: string;
  /** Paths that may be changed. Defaults to every path. */
  isEditable?: (path: string) => boolean;
  maxFileBytes?: number;
  userAgent?: string;
  messages?: Partial<Messages>;
}

export interface CreatePullRequestInput {
  changes: FileChange[];
  title: string;
  body?: string;
}

export interface AppendPullRequestInput {
  changes: FileChange[];
  /** The commit message. Defaults to {@link Messages.appendCommitMessage}. */
  message?: string;
  /** If set, only pull requests whose base is this branch can be appended to. */
  baseBranch?: string;
}

export interface PullRequestResult {
  number: number;
  url: string;
  /** The pull request's head branch. */
  branch: string;
  /** The SHA of the commit that was added. */
  head: string;
}

interface PullRequest {
  number: number;
  html_url: string;
  state: string;
  head: { ref: string; repo: { full_name: string } | null };
  base?: { ref: string };
}

function messagesOf(options: PullRequestOptions): Messages {
  return { ...defaultMessages, ...options.messages };
}

function storeOf(options: PullRequestOptions, branch: string) {
  return new GithubStore({
    token: options.token,
    repo: options.repo,
    branch,
    isEditable: options.isEditable,
    maxFileBytes: options.maxFileBytes,
    userAgent: options.userAgent,
    messages: options.messages,
  });
}

/** A 403 from a pull request call becomes a message that asks for the permission. */
async function pullRequestCall<T>(messages: Messages, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpError && error.status === 403)
      throw new HttpError(403, messages.pullRequestPermission);
    throw error;
  }
}

function branchId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => idAlphabet[byte % idAlphabet.length]).join("");
}

function singleLine(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function validateChanges(options: PullRequestOptions, messages: Messages, changes: FileChange[]) {
  const isEditable = options.isEditable ?? (() => true);
  const maxBytes = options.maxFileBytes ?? defaultMaxFileBytes;
  if (!Array.isArray(changes) || changes.length === 0) throw new HttpError(400, messages.noChanges);
  if (changes.length > maxChanges) throw new HttpError(400, messages.tooManyChanges);
  const seen = new Set<string>();
  for (const change of changes) {
    if (typeof change.path !== "string" || !isEditable(change.path))
      throw new HttpError(400, messages.invalidPath);
    if (seen.has(change.path)) throw new HttpError(400, messages.duplicatePath);
    seen.add(change.path);
    if (change.source === null && change.original === null)
      throw new HttpError(400, messages.deleteNeedsOriginal);
    if (change.source !== null && new TextEncoder().encode(change.source).length > maxBytes)
      throw new HttpError(413, messages.fileTooLarge);
  }
  if (changes.every((change) => change.source === change.original))
    throw new HttpError(400, messages.nothingChanged);
}

/** A commit on top of `snapshot` that moves no ref. Throws a 409 before writing if any file changed. */
class Committer extends GithubStore {
  async build(snapshot: Snapshot, changes: FileChange[], message: string) {
    for (const change of changes) {
      const entry = snapshot.entries.find((e) => e.path === change.path);
      if (
        change.original === null
          ? !!entry
          : !entry || (await this.read(snapshot, change.path)) !== change.original
      )
        throw new HttpError(409, this.messages.stale);
    }
    return this.createCommit(snapshot, this.treeEntries(changes), message);
  }
}

function committerOf(options: PullRequestOptions, branch: string) {
  return new Committer({
    token: options.token,
    repo: options.repo,
    branch,
    isEditable: options.isEditable,
    maxFileBytes: options.maxFileBytes,
    userAgent: options.userAgent,
    messages: options.messages,
  });
}

/**
 * Commits `changes` on top of `baseBranch` onto a new `<branchPrefix><id>` branch and opens a pull request.
 *
 * Conflict detection and the commit come first, and the branch is created last, so a conflict
 * leaves no branch behind. A branch name that already exists is retried with another id. If the
 * pull request cannot be created the branch is kept and the error names it, because a network
 * error may hide a pull request that was in fact created, and deleting its branch would close it.
 *
 * @throws HttpError 400 invalid input / 403 the branch cannot be created or the pull request
 *   permission is missing / 409 conflict
 */
export async function createPullRequest(
  options: PullRequestOptions,
  baseBranch: string,
  input: CreatePullRequestInput,
): Promise<PullRequestResult> {
  const messages = messagesOf(options);
  const title = typeof input.title === "string" ? singleLine(input.title) : "";
  if (!title || title.length > maxTitleLength) throw new HttpError(400, messages.invalidTitle);
  if (
    input.body !== undefined &&
    (typeof input.body !== "string" || input.body.length > maxBodyLength)
  )
    throw new HttpError(400, messages.bodyTooLong);
  validateChanges(options, messages, input.changes);

  const base = committerOf(options, baseBranch);
  const snapshot = await base.snapshot();
  const commit = await base.build(snapshot, input.changes, messages.createCommitMessage(title));

  let branch = "";
  for (let attempt = 1; ; attempt++) {
    branch = options.branchPrefix + branchId();
    try {
      await base.api("/git/refs", "POST", { ref: "refs/heads/" + branch, sha: commit });
      break;
    } catch (error) {
      if (error instanceof HttpError && error.status === 403)
        throw new HttpError(403, messages.branchForbidden(options.branchPrefix));
      // An existing ref makes GitHub answer 422, which the store reports as 409.
      if (!(error instanceof HttpError && error.status === 409) || attempt >= branchAttempts)
        throw error;
    }
  }

  try {
    const pull = await pullRequestCall(messages, () =>
      base.api<{ number: number; html_url: string }>("/pulls", "POST", {
        title,
        head: branch,
        base: baseBranch,
        body: input.body ?? "",
      }),
    );
    return { number: pull.number, url: pull.html_url, branch, head: commit };
  } catch (error) {
    if (error instanceof HttpError)
      throw new HttpError(error.status, messages.pullFailed(error.message, branch));
    throw error;
  }
}

/**
 * Checks that a pull request may be appended to and returns it. `branch` is its head branch.
 *
 * @throws HttpError 403 not eligible (branch name, fork, base) or the permission is missing /
 *   404 no such pull request / 409 closed
 */
export async function findAppendablePullRequest(
  options: PullRequestOptions,
  pullNumber: number,
  baseBranch?: string,
): Promise<Omit<PullRequestResult, "head">> {
  const messages = messagesOf(options);
  if (!Number.isSafeInteger(pullNumber) || pullNumber <= 0)
    throw new HttpError(400, messages.invalidPullNumber);
  const probe = storeOf(options, "");
  const pull = await pullRequestCall(messages, () =>
    probe.api<PullRequest>("/pulls/" + pullNumber).catch((error: unknown) => {
      if (error instanceof HttpError && error.status === 404)
        throw new HttpError(404, messages.pullNotFound);
      throw error;
    }),
  );
  if (pull.state !== "open") throw new HttpError(409, messages.pullClosed);
  const branch = pull.head.ref;
  if (!branch.startsWith(options.branchPrefix) || branch.length === options.branchPrefix.length)
    throw new HttpError(403, messages.pullBranchOnly(options.branchPrefix));
  if (pull.head.repo?.full_name.toLowerCase() !== options.repo.toLowerCase())
    throw new HttpError(403, messages.pullFork);
  if (baseBranch !== undefined && pull.base?.ref !== baseBranch)
    throw new HttpError(403, messages.pullBaseOnly(baseBranch));
  return { number: pull.number, url: pull.html_url, branch };
}

/**
 * Adds one commit to an open pull request of the repository whose head starts with the prefix.
 * `original` is compared with the content on the pull request's head branch.
 *
 * @throws HttpError 400 invalid input / 403 not eligible ({@link findAppendablePullRequest}) or
 *   the permission is missing / 404 no such pull request / 409 closed or conflict
 */
export async function appendToPullRequest(
  options: PullRequestOptions,
  pullNumber: number,
  input: AppendPullRequestInput,
): Promise<PullRequestResult> {
  const messages = messagesOf(options);
  const message = input.message === undefined ? "" : singleLine(input.message);
  if (message.length > maxTitleLength) throw new HttpError(400, messages.commitMessageTooLong);
  validateChanges(options, messages, input.changes);

  const pull = await findAppendablePullRequest(options, pullNumber, input.baseBranch);
  const library = committerOf(options, pull.branch);
  const snapshot = await library.snapshot();
  const commit = await library.build(
    snapshot,
    input.changes,
    message || messages.appendCommitMessage,
  );
  // No force: if the head moved meanwhile, GitHub refuses and the call fails with a 409.
  await library.api(refPath(pull.branch), "PATCH", { sha: commit, force: false });
  return { ...pull, head: commit };
}
