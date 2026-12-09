import type { CloudEnv, Session } from "../auth.ts";
import { HttpError } from "../github.ts";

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
