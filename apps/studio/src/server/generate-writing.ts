import { Agent, type AgentExecutionOptions } from "@mastra/core/agent";
import { ModelRouterLanguageModel, ModelsDevGateway } from "@mastra/core/llm";
import { noopLogger } from "@mastra/core/logger";
import { createSkill } from "@mastra/core/skills";
import type { z } from "zod";
import type { GenerateWritingSuggestionBody } from "../shared/api.zod.ts";
import { writingInstructions } from "../shared/writing-assist.ts";
import type { WritingStage } from "../shared/writing-progress.ts";
import { researchLinks } from "./link-research.ts";
import { rejected, WritingGenerationError } from "./writing-errors.ts";
import {
  finishSuggestion,
  linkResearchProcessor,
  writingClockProcessor,
  writingRequestContext,
  zennNotationProcessor,
  type WritingCall,
  type WritingSession,
} from "./writing-processors.ts";
import { runRewrite, type Attempt, type Generated } from "./writing-workflow.ts";

export { WritingGenerationError, ZennNotationError } from "./writing-errors.ts";

export const invalidWritingRequest = "モデル、API キー、本文の文字数を確認してください";

class WritingModelGateway extends ModelsDevGateway {
  override buildUrl(model: string) {
    // User-supplied keys must go to the corresponding provider's public API.
    if (model.startsWith("anthropic/")) return "https://api.anthropic.com/v1";
    if (model.startsWith("openai/")) return "https://api.openai.com/v1";
    throw Error("Unsupported writing model provider");
  }
}

const writingGateway = new WritingModelGateway();

const editingSkill = createSkill({
  name: "zenn-technical-editing",
  description: "Zenn の技術記事で推敲時に維持する内容と記法。",
  instructions:
    "原稿の技術的な意味、手順と前提条件、コードの挙動、リンク先、Zenn 固有の記法を保持してください。バージョン、測定結果、出典を推測で補わないでください。表記と用語を揃え、原稿と同じ文体で書いてください。",
});

// Summarized from https://zenn.dev/zenn/articles/markdown-guide. Models otherwise treat these as plain text.
const zennNotationSkill = createSkill({
  name: "zenn-markdown",
  description: "Zenn 独自の Markdown 記法。",
  instructions: [
    "原稿は Zenn の Markdown です。通常の Markdown に加えて、次の Zenn 独自記法があります。",
    "- :::message と ::: で囲むとメッセージ枠、:::message alert は警告枠になります。:::details タイトル は折りたたみです。入れ子にするときは外側を ::::（コロン4つ）にします。",
    "- コードブロックは ```js:ファイル名 で言語とファイル名を指定します。```diff js は差分のハイライトで、行頭の + - が意味を持ちます。```mermaid は図、```html-embed は HTML と CSS の図として表示されます。",
    "- 前後を空行で挟んだ URL だけの行はリンクカードや埋め込みになります（GitHub のファイル、X のポスト、YouTube など）。@[card](URL)、@[gist](URL)、@[codepen](URL)、@[speakerdeck](ID) などの埋め込み記法もあります。",
    "- 画像は ![alt](URL =250x) で幅を指定でき、直後の行の *テキスト* はキャプションになります。",
    "- $$ で囲むと KaTeX の数式ブロック、$...$ はインライン数式です。脚注は [^1] と [^1]: 内容、またはインラインの ^[内容] で書きます。",
    "- <!-- --> は公開ページに表示されない著者用のメモです。HTML タグは <br> 以外は表示されません。",
    "これらの記法は崩さず、URL を普通の文中に埋めてカードを消したり、::: の閉じを失ったりしないでください。",
  ].join("\n"),
});

type WritingInput = z.output<typeof GenerateWritingSuggestionBody>;
type Effort = WritingInput["effort"];

function tokenCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function providerOptions(effort: Effort): AgentExecutionOptions["providerOptions"] {
  if (!effort) return { openai: { store: false } };
  return {
    // Adaptive thinking must be explicit for Claude Sonnet 4.6; newer Claude models always think.
    anthropic: { thinking: { type: "adaptive" }, effort },
    openai: { store: false, reasoningEffort: effort },
  };
}

function writingAgent(model: ModelRouterLanguageModel) {
  // Built per request: the model carries the user's API key.
  const agent = new Agent({
    id: "zenn-writing",
    name: "Zenn writing assistant",
    // Each call sets its own instructions.
    instructions: "",
    model,
    inputProcessors: [zennNotationProcessor, linkResearchProcessor, writingClockProcessor],
    // Retries would be billed to the user's key.
    errorProcessorDefaults: false,
  });
  // Provider errors would otherwise be logged with the manuscript in the request body.
  agent.__setLogger(noopLogger);
  return agent;
}

async function generateText(
  agent: Agent,
  call: WritingCall,
  instructions: string,
  input: object,
  effort: Effort,
): Promise<Generated> {
  const result = await agent.generate(JSON.stringify(input), {
    instructions,
    requestContext: writingRequestContext(call),
    abortSignal: call.session.signal,
    // Thinking and reasoning tokens count toward this limit.
    modelSettings: { maxOutputTokens: 32_000 },
    providerOptions: providerOptions(effort),
  });
  if (result.error) throw result.error;
  if (result.finishReason === "length")
    throw new WritingGenerationError(
      "提案が長すぎます。原稿を短くして再試行してください",
      422,
      "length",
    );
  const text = result.text.trim();
  if (result.finishReason !== "stop" || !text)
    throw Error("Model did not finish generating a suggestion");
  const usage = result.totalUsage;
  const inputTokens = tokenCount(usage.inputTokens);
  const outputTokens = tokenCount(usage.outputTokens);
  return {
    text,
    elapsedMs: Math.round(performance.now() - (call.started ?? performance.now())),
    tokens:
      tokenCount(usage.totalTokens) ??
      (inputTokens !== undefined && outputTokens !== undefined
        ? inputTokens + outputTokens
        : undefined),
  };
}

const variant = ({ text, elapsedMs, tokens, repairs }: Attempt) => ({
  text,
  elapsedMs,
  tokens,
  repairs,
});

export async function generateWritingSuggestion(
  {
    model,
    apiKey,
    task,
    body,
    instruction,
    compareRewrite,
    effort,
    researchLinks: research,
  }: WritingInput & { apiKey: string },
  disconnected: AbortSignal,
  onStage?: (stage: WritingStage) => void,
) {
  if (!body.trim()) throw new WritingGenerationError("原稿の本文を入力してください", 400);
  if (compareRewrite && task !== "rewrite")
    throw new WritingGenerationError("独立レビューは本文の推敲で利用できます", 400);
  const timeout = AbortSignal.timeout(180_000);
  const signal = AbortSignal.any([timeout, disconnected]);
  try {
    const agent = writingAgent(
      new ModelRouterLanguageModel({ id: model, apiKey }, [writingGateway]),
    );
    const session: WritingSession = { task, body, research: !!research, signal };
    const generate = (stage: WritingCall["stage"], base: string, input: object) =>
      generateText(
        agent,
        { session, stage },
        [base, editingSkill.instructions, zennNotationSkill.instructions].join("\n"),
        input,
        effort,
      );
    if (task === "rewrite") {
      const { draft, reviewed } = await runRewrite(
        { session, generate },
        { instruction: instruction.trim(), compare: !!compareRewrite },
        onStage,
      );
      if (!compareRewrite) return draft.text;
      if (!reviewed) throw Error("Rewrite workflow skipped the review");
      return { draft: variant(draft), reviewed: variant(reviewed) };
    }
    if (research) {
      onStage?.("research");
      await (session.linkedPages = researchLinks(body, signal));
    }
    onStage?.("draft");
    const { text } = await generate("draft", writingInstructions(task), {
      manuscript: body,
      instruction: instruction.trim(),
    });
    if (task === "review") return text;
    const finished = finishSuggestion(session, text);
    if ("failure" in finished) throw rejected(finished.failure, text);
    return finished.text;
  } catch (error) {
    if (error instanceof WritingGenerationError) throw error;
    if (timeout.aborted)
      throw new WritingGenerationError("モデルの応答がタイムアウトしました", 504);
  }
  throw new WritingGenerationError(
    "提案を取得できませんでした。API キー、モデルへのアクセス権、API の利用枠を確認してください",
    502,
  );
}
