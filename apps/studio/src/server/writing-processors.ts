import type { ProcessInputArgs, Processor } from "@mastra/core/processors";
import { RequestContext } from "@mastra/core/request-context";
import {
  checkSuggestion,
  notationProblem as markerProblem,
  protectMarkdown,
  type ProtectedBlock,
} from "@utakatakyosui/zenn-manuscript";
import {
  linkedPagesNotice,
  researchLinks,
  type LinkedPage,
} from "@utakatakyosui/zenn-manuscript/links";
import type { WritingFailure } from "./writing-errors.ts";

/** Per-request state. A Worker isolate serves concurrent requests, so processors keep nothing themselves. */
export interface WritingSession {
  task: "review" | "rewrite" | "continue";
  body: string;
  research: boolean;
  signal: AbortSignal;
  /** Checked before each link request; the Node server passes a DNS check, the Worker none. */
  allowHost?: (host: string) => Promise<boolean>;
  linkedPages?: Promise<LinkedPage[]>;
  protected?: { markdown: string; blocks: ProtectedBlock[] };
}

/** One model call within a session. */
export interface WritingCall {
  session: WritingSession;
  stage: "draft" | "review" | "repair";
  started?: number;
}

const callKey = "writing-call";

export const writingRequestContext = (call: WritingCall) => new RequestContext([[callKey, call]]);

function writingCall(requestContext: RequestContext | undefined) {
  const call = requestContext?.get(callKey) as WritingCall | undefined;
  if (!call) throw Error("Writing processors need a writing call in the request context");
  return call;
}

type Message = ProcessInputArgs["messages"][number];

const replaceText = (message: Message, text: string): Message => ({
  ...message,
  content: {
    ...message.content,
    parts: [{ type: "text", text }],
    content: typeof message.content.content === "string" ? text : message.content.content,
  },
});

/** The user message is the JSON the model receives; processors add fields to it. */
function editPayload(messages: Message[], edit: (payload: Record<string, unknown>) => void) {
  const index = messages.findLastIndex((message) => message.role === "user");
  const part = messages[index]?.content.parts.find((part) => part.type === "text");
  if (!part) throw Error("Writing request has no JSON message");
  const payload = JSON.parse(part.text) as Record<string, unknown>;
  edit(payload);
  return messages.with(index, replaceText(messages[index], JSON.stringify(payload)));
}

/** Restores Zenn blocks hidden from the model, then returns why a suggestion that lost any of them is rejected. */
export function finishSuggestion(
  session: WritingSession,
  suggestion: string,
): { text: string } | { failure: WritingFailure } {
  return checkSuggestion(session.body, suggestion, {
    preserveNotation: session.task === "rewrite",
    blocks: session.protected?.blocks,
  });
}

/** Describes, for the model, which markers a suggestion that failed the Zenn notation check got wrong. */
export const notationProblem = (session: WritingSession, marked: string) =>
  markerProblem(session.protected?.blocks ?? [], marked);

/**
 * Rewrites only show the model markers for Zenn blocks, so it cannot alter them.
 * Every call in a session shares one set of markers.
 */
export const zennNotationProcessor = {
  id: "zenn-notation",
  processInput({ messages, requestContext }) {
    const { session } = writingCall(requestContext);
    if (session.task !== "rewrite") return messages;
    session.protected ??= protectMarkdown(session.body, crypto.randomUUID().slice(0, 8));
    const { markdown, blocks } = session.protected;
    return editPayload(messages, (payload) => {
      payload.manuscript = markdown;
      if (blocks.length) payload.preservedBlocks = blocks;
    });
  },
} satisfies Processor<"zenn-notation">;

/** Linked pages of the original manuscript, fetched once per session. */
export const sessionLinks = (session: WritingSession) =>
  (session.linkedPages ??= researchLinks(session.body, session.signal, {
    allowHost: session.allowHost,
  }));

/** Fetches linked pages once per session, from the original manuscript, and passes them as reference data. */
export const linkResearchProcessor = {
  id: "link-research",
  async processInput({ messages, systemMessages, requestContext }) {
    const { session } = writingCall(requestContext);
    if (!session.research) return messages;
    const linkedPages = await sessionLinks(session);
    if (!linkedPages.length) return messages;
    return {
      messages: editPayload(messages, (payload) => {
        payload.linkedPages = linkedPages;
      }),
      systemMessages: [...systemMessages, { role: "system", content: linkedPagesNotice }],
    };
  },
} satisfies Processor<"link-research">;

/** Starts the clock right before the model request, after research. */
export const writingClockProcessor = {
  id: "writing-clock",
  processInputStep({ requestContext }) {
    writingCall(requestContext).started ??= performance.now();
  },
} satisfies Processor<"writing-clock">;
