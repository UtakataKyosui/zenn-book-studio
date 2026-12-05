import type { CloudflareLanguageModelId } from "agents/models/ai-sdk";
import type { WorkersAiModel } from "./generate-writing.ts";

/**
 * Workers AI through Cloudflare's REST API, for the local server, which has no AI binding.
 * The token is only sent to api.cloudflare.com and gateway.ai.cloudflare.com.
 * `agents` is loaded here, on first use, so a run that never picks a Workers AI model doesn't pay for it.
 */
export async function restWorkersAi(accountId: string, apiToken: string): Promise<WorkersAiModel> {
  const { createAI } = await import("agents/models/ai-sdk");
  const ai = createAI({ accountId, apiToken, collectLog: false });
  return (modelId) => ai(modelId as CloudflareLanguageModelId);
}
