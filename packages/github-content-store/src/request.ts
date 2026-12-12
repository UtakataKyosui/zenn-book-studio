import { defaultMessages, type Messages } from "./messages.ts";

export class GithubNetworkError {
  readonly _tag = "GithubNetworkError";
}
export class GithubResponseError {
  readonly _tag = "GithubResponseError";
  readonly status: number;
  readonly rateLimited: boolean;

  constructor(status: number, rateLimited: boolean) {
    this.status = status;
    this.rateLimited = rateLimited;
  }
}
export class GithubPayloadError {
  readonly _tag = "GithubPayloadError";
}

export type GithubFailure = GithubNetworkError | GithubResponseError | GithubPayloadError;
export type GithubResult<A> =
  | { readonly _tag: "Success"; readonly success: A }
  | { readonly _tag: "Failure"; readonly failure: GithubFailure };

// Never retain request headers, tokens, or upstream response bodies in errors.
async function respond<A>(
  url: string,
  init: RequestInit,
  read: (response: Response) => Promise<A>,
): Promise<GithubResult<A>> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  } catch {
    return { _tag: "Failure", failure: new GithubNetworkError() };
  }
  if (!response.ok)
    return {
      _tag: "Failure",
      failure: new GithubResponseError(
        response.status,
        response.status === 429 ||
          (response.status === 403 &&
            (response.headers.get("X-RateLimit-Remaining") === "0" ||
              response.headers.has("Retry-After"))),
      ),
    };
  try {
    return { _tag: "Success", success: await read(response) };
  } catch {
    return { _tag: "Failure", failure: new GithubPayloadError() };
  }
}

/** Fetches a JSON response. Never throws: failures come back as a `Failure` that holds no secrets. */
export function githubJson(url: string, init: RequestInit) {
  return respond(url, init, (response): Promise<unknown> => response.json());
}

/** A response body as bytes, such as a blob requested with the raw media type. */
export function githubRaw(url: string, init: RequestInit) {
  return respond(
    url,
    init,
    async (response) => new Uint8Array(await response.arrayBuffer()) as Uint8Array<ArrayBuffer>,
  );
}

/** The status and message to show for a failed GitHub call. */
export function githubErrorResponse(
  error: GithubFailure,
  messages: Pick<
    Messages,
    | "network"
    | "payload"
    | "unauthorized"
    | "rateLimited"
    | "forbidden"
    | "notFound"
    | "conflict"
    | "upstream"
  > = defaultMessages,
) {
  switch (error._tag) {
    case "GithubNetworkError":
      return { status: 502, message: messages.network };
    case "GithubPayloadError":
      return { status: 502, message: messages.payload };
    case "GithubResponseError":
      if (error.status === 401) return { status: 401, message: messages.unauthorized };
      if (error.rateLimited) return { status: 429, message: messages.rateLimited };
      if (error.status === 403) return { status: 403, message: messages.forbidden };
      if (error.status === 404) return { status: 404, message: messages.notFound };
      if ([409, 422].includes(error.status)) return { status: 409, message: messages.conflict };
      return { status: 502, message: messages.upstream };
  }
}
