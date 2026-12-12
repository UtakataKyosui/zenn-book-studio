import { Data, Effect } from "effect";

export class GithubNetworkError extends Data.TaggedError("GithubNetworkError")<{}> {}
export class GithubResponseError extends Data.TaggedError("GithubResponseError")<{
  readonly status: number;
  readonly rateLimited: boolean;
}> {}
export class GithubPayloadError extends Data.TaggedError("GithubPayloadError")<{}> {}

// Never retain request headers, tokens, or upstream response bodies in errors.
export function githubRequest(url: string, init: RequestInit) {
  return githubResponse(url, init, (response): Promise<unknown> => response.json());
}

/** A GitHub response body as bytes, such as a blob requested with the raw media type. */
export function githubBytes(url: string, init: RequestInit) {
  return githubResponse(
    url,
    init,
    async (response) => new Uint8Array(await response.arrayBuffer()) as Uint8Array<ArrayBuffer>,
  );
}

const githubGraphqlUrl = "https://api.github.com/graphql";

/**
 * A GitHub GraphQL query's `data`, or null when it has none. GraphQL reports errors such as a
 * missing object next to partial data with status 200, so the data is returned as it is and the
 * caller checks every field it uses.
 */
export function githubGraphqlRequest(init: RequestInit) {
  return githubRequest(githubGraphqlUrl, init).pipe(
    Effect.flatMap((body) => {
      const isRecord = (value: unknown) =>
        typeof value === "object" && value !== null && !Array.isArray(value);
      if (!isRecord(body)) return Effect.fail(new GithubPayloadError());
      const data = (body as { data?: unknown }).data ?? null;
      if (data !== null && !isRecord(data)) return Effect.fail(new GithubPayloadError());
      return Effect.succeed(data as Record<string, unknown> | null);
    }),
  );
}

function githubResponse<A>(
  url: string,
  init: RequestInit,
  read: (response: Response) => Promise<A>,
) {
  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      try: () => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) }),
      catch: () => new GithubNetworkError(),
    });
    if (!response.ok)
      return yield* Effect.fail(
        new GithubResponseError({
          status: response.status,
          rateLimited:
            response.status === 429 ||
            (response.status === 403 &&
              (response.headers.get("X-RateLimit-Remaining") === "0" ||
                response.headers.has("Retry-After"))),
        }),
      );
    return yield* Effect.tryPromise({
      try: () => read(response),
      catch: () => new GithubPayloadError(),
    });
  });
}

export function githubErrorResponse(
  error: GithubNetworkError | GithubResponseError | GithubPayloadError,
) {
  switch (error._tag) {
    case "GithubNetworkError":
      return {
        status: 502,
        message: "GitHubに接続できませんでした。しばらく待って再読み込みしてください",
      };
    case "GithubPayloadError":
      return {
        status: 502,
        message: "GitHubからの応答を読み取れませんでした。再読み込みしてください",
      };
    case "GithubResponseError":
      if (error.status === 401)
        return { status: 401, message: "GitHubの認証が切れています。再ログインしてください" };
      if (error.rateLimited)
        return {
          status: 429,
          message: "GitHub APIの利用制限に達しました。しばらく待って再読み込みしてください",
        };
      if (error.status === 403)
        return {
          status: 403,
          message: "GitHubへのアクセスが拒否されました。アプリの権限と組織の承認を確認してください",
        };
      if (error.status === 404)
        return { status: 404, message: "リポジトリ・ブランチ・ファイルが見つかりません" };
      if ([409, 422].includes(error.status))
        return {
          status: 409,
          message:
            "GitHubの更新と競合しました。再読込してください（ブランチ保護設定も確認してください）",
        };
      return {
        status: 502,
        message: "GitHub APIでエラーが発生しました。しばらく待って再読み込みしてください",
      };
  }
}

export function githubJson(url: string, init: RequestInit) {
  return Effect.runPromise(githubRequest(url, init).pipe(Effect.result));
}

export function githubRaw(url: string, init: RequestInit) {
  return Effect.runPromise(githubBytes(url, init).pipe(Effect.result));
}

export function githubGraphql(init: RequestInit) {
  return Effect.runPromise(githubGraphqlRequest(init).pipe(Effect.result));
}
