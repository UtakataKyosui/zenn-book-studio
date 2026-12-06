import type { CloudflareLanguageModelId } from "agents/models/ai-sdk";
import {
  CloudflareLoginError,
  loginRequiredMessage,
  type CloudflareOAuth,
} from "./cloudflare-oauth.ts";
import type { WorkersAiModel } from "./generate-writing.ts";
import { WritingGenerationError } from "./writing-errors.ts";

/**
 * Workers AI through Cloudflare's REST API, for the local server.
 * The token is only sent to api.cloudflare.com and gateway.ai.cloudflare.com.
 * `agents` is loaded here, on first use, so a run that never picks a Workers AI model doesn't pay for it.
 */
export async function restWorkersAi(accountId: string, apiToken: string): Promise<WorkersAiModel> {
  const { createAI } = await import("agents/models/ai-sdk");
  const ai = createAI({ accountId, apiToken, collectLog: false });
  return (modelId) => ai(modelId as CloudflareLanguageModelId);
}

/** Whether an upstream error, or anything it was caused by, is Cloudflare refusing the token. */
export function unauthorized(error: unknown) {
  for (let depth = 0; depth < 5 && typeof error === "object" && error; depth++) {
    const { statusCode, status, cause } = error as Record<string, unknown>;
    if (statusCode === 401 || status === 401) return true;
    error = cause;
  }
  return false;
}

/**
 * Workers AI as the writer signed in with Cloudflare. A call Cloudflare refuses with 401 is repeated once
 * with a refreshed token (a refused call is not billed); if that fails too, the writer is asked to sign in again.
 */
export async function oauthWorkersAi(oauth: CloudflareOAuth): Promise<WorkersAiModel> {
  const { createAI } = await import("agents/models/ai-sdk");
  const accountId = oauth.accountId!;
  const first = await oauth.accessToken();
  const build = (apiToken: string, modelId: string) =>
    createAI({ accountId, apiToken, collectLog: false })(modelId as CloudflareLanguageModelId);
  return (modelId) => {
    let used = first;
    let model = build(used, modelId);
    async function call<T>(run: (model: ReturnType<typeof build>) => PromiseLike<T>) {
      try {
        return await run(model);
      } catch (error) {
        if (!unauthorized(error)) throw error;
      }
      try {
        used = await oauth.refresh(used);
      } catch (error) {
        throw error instanceof CloudflareLoginError
          ? new WritingGenerationError(error.message, error.status)
          : new WritingGenerationError(loginRequiredMessage, 401);
      }
      model = build(used, modelId);
      try {
        return await run(model);
      } catch (error) {
        throw unauthorized(error) ? new WritingGenerationError(loginRequiredMessage, 401) : error;
      }
    }
    return new Proxy({} as typeof model, {
      get(_target, property) {
        if (property === "doGenerate")
          return (options: never) => call((m) => m.doGenerate(options));
        if (property === "doStream") return (options: never) => call((m) => m.doStream(options));
        const value: unknown = Reflect.get(model, property);
        return typeof value === "function" ? value.bind(model) : value;
      },
      has: (_target, property) => Reflect.has(model, property),
    });
  };
}
