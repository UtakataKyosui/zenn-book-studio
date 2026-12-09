import { createAI, type CloudflareLanguageModelId } from "agents/models/ai-sdk";
import { GenerateWritingSuggestionBody } from "../../shared/api.zod.ts";
import { decode } from "../../shared/validate.ts";
import { writingProvider } from "../../shared/writing-assist.ts";
import { writingProgressType } from "../../shared/writing-progress.ts";
import {
  generateWritingReview,
  generateWritingSuggestion,
  invalidWritingRequest,
  type WorkersAiModel,
} from "../../server/generate-writing.ts";
import { streamWritingSuggestion } from "../../server/writing-progress.ts";
import { readCloudflareLogin } from "../cloudflare-auth.ts";
import { GithubLibrary, HttpError, readStyleGuide } from "../github.ts";
import { readWritingKey } from "../writing-keys.ts";
import { body, json, text } from "./common.ts";
import { openedRepository, type PrivateHandler } from "./handler.ts";

export const writingAssist: PrivateHandler = async (request, env, session) => {
  const { repo, branch } = openedRepository(session);
  const input = decode(
    GenerateWritingSuggestionBody,
    await body(request),
    () => new HttpError(400, invalidWritingRequest),
  );
  const provider = writingProvider(input.model);
  let apiKey: string | undefined;
  let workersAi: WorkersAiModel | undefined;
  if (provider === "workers-ai") {
    // Typed credentials win over the Cloudflare sign-in.
    const typed = input.accountId && input.apiKey ? input : null;
    const login = typed ? null : await readCloudflareLogin(request, env, session);
    if (!typed && !login)
      throw new HttpError(
        400,
        "Cloudflare にログインするか、アカウント ID と API トークンを入力してください",
      );
    // The user's own account pays for the call. The manuscript must not be kept in AI Gateway's request log.
    const ai = createAI({
      accountId: typed?.accountId ?? login!.accountId,
      apiToken: typed?.apiKey ?? login!.accessToken,
      collectLog: false,
    });
    workersAi = (modelId) => ai(modelId as CloudflareLanguageModelId);
  } else {
    apiKey = input.apiKey ?? (await readWritingKey(request, env, session, provider)) ?? undefined;
    if (!apiKey) throw new HttpError(400, "選んだ提供元の API キーを入力してください");
  }
  let styleRules: string | undefined;
  if (input.styleGuide) {
    const library = new GithubLibrary(session.token, repo, branch);
    styleRules = (await readStyleGuide(library, await library.snapshot()))?.text;
  }
  const writing = { ...input, apiKey, workersAi, styleRules };
  if (input.task === "rewrite" && request.headers.get("Accept") === writingProgressType) {
    return streamWritingSuggestion(writing, request.signal);
  }
  if (input.task === "review" && request.headers.get("Accept")?.includes("application/json")) {
    return json(await generateWritingReview({ ...writing, task: "review" }, request.signal));
  }
  const suggestion = await generateWritingSuggestion(writing, request.signal);
  return typeof suggestion === "string" ? text(suggestion) : json(suggestion);
};
