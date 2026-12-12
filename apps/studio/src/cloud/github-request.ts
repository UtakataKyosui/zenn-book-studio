import {
  githubErrorResponse as describe,
  type GithubFailure,
} from "@utakatakyosui/github-content-store";
import { githubMessages } from "./github-messages.ts";

export { githubGraphql, githubJson, githubRaw } from "@utakatakyosui/github-content-store";

/** The status and Japanese message to show for a failed GitHub call. */
export function githubErrorResponse(error: GithubFailure) {
  return describe(error, githubMessages);
}
