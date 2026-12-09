import type { CloudEnv, Session } from "../auth.ts";
import { GithubLibrary, HttpError } from "../github.ts";

/** An endpoint for a signed-in user. */
export type PrivateHandler = (
  request: Request,
  env: CloudEnv,
  session: Session,
) => Promise<Response>;

/** The repository and branch the user has opened. */
export function openedRepository(session: Session) {
  if (!session.repo || !session.branch) throw new HttpError(409, "原稿リポジトリを開いてください");
  return { repo: session.repo, branch: session.branch };
}

/** The user's repository at the tip of the opened branch. */
export async function openLibrary(session: Session) {
  const { repo, branch } = openedRepository(session);
  const library = new GithubLibrary(session.token, repo, branch);
  return { library, snapshot: await library.snapshot() };
}
