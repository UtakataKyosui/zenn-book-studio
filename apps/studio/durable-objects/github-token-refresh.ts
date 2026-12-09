import { defineDurableObject } from "void/durable";
import { GithubTokenRefresh } from "../src/cloud/auth.ts";

export const GithubTokenRefreshObject = defineDurableObject({
  name: "github-token-refresh",
  class: GithubTokenRefresh as unknown as Parameters<typeof defineDurableObject>[0]["class"],
});

export default GithubTokenRefreshObject;
