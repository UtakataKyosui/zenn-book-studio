import { afterEach, expect, test, vi } from "vite-plus/test";
import { manuscriptLinks, researchLinks } from "@utakatakyosui/zenn-manuscript/links";
import { generateWritingSuggestion } from "../../src/server/generate-writing.ts";

const signal = new AbortController().signal;

afterEach(() => {
  vi.unstubAllGlobals();
});

test("manuscript links include Markdown links, cards and URL-only lines but never local hosts", () => {
  const body = [
    "[ドキュメント](https://docs.example.com/guide) と <https://example.org/a>",
    "@[card](https://card.example.net/page)",
    "",
    "https://github.com/octocat/Hello-World/blob/master/README",
    "",
    "[local](http://localhost:3000) [ip](http://127.0.0.1/) [v6](http://[::1]/)",
    "[meta](http://169.254.169.254/latest) [lan](https://nas.local/) [ftp](ftp://example.com/)",
    "[dup](https://docs.example.com/guide)",
    "```sh",
    "https://sample.example.com/in-code",
    "```",
  ].join("\n");
  expect(manuscriptLinks(body)).toEqual([
    "https://docs.example.com/guide",
    "https://card.example.net/page",
    "https://example.org/a",
    "https://github.com/octocat/Hello-World/blob/master/README",
  ]);
  const many = Array.from({ length: 8 }, (_, i) => `[${i}](https://e${i}.example.com/)`).join(" ");
  expect(manuscriptLinks(many)).toHaveLength(5);
});

test("linked pages are summarized and redirects to local hosts are not followed", async () => {
  const requested: string[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = new Request(input).url;
    requested.push(url);
    if (url === "https://docs.example.com/guide") {
      return new Response(
        '<html><head><title>Guide &amp; API</title><meta name="description" content="概要です"><script>ignore()</script></head><body><nav>menu</nav><main><h1>導入</h1><p>Node.js 22 が必要です。</p></main></body></html>',
        { headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }
    if (url === "https://redirect.example.com/") {
      return new Response(null, { status: 302, headers: { Location: "http://127.0.0.1/admin" } });
    }
    return new Response("binary", { headers: { "Content-Type": "application/octet-stream" } });
  });
  const pages = await researchLinks(
    "[a](https://docs.example.com/guide) [b](https://redirect.example.com/) [c](https://files.example.com/x.zip)",
    signal,
  );
  expect(pages).toEqual([
    {
      url: "https://docs.example.com/guide",
      title: "Guide & API",
      excerpt: "概要です\n導入 Node.js 22 が必要です。",
    },
    { url: "https://redirect.example.com/", unavailable: true },
    { url: "https://files.example.com/x.zip", unavailable: true },
  ]);
  expect(requested).not.toContain("http://127.0.0.1/admin");
});

test("linked page excerpts are passed to the model as reference data", async () => {
  const progress: string[] = [];
  let modelInput: unknown;
  let system = "";
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url !== "https://api.anthropic.com/v1/messages") {
      return new Response("<title>Spec</title><p>仕様の本文</p>", {
        headers: { "Content-Type": "text/html" },
      });
    }
    const sent = (await request.json()) as {
      messages: { content: { text: string }[] }[];
      system: unknown;
    };
    modelInput = JSON.parse(sent.messages[0].content[0].text);
    system = JSON.stringify(sent.system);
    return Response.json({
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "claude-sonnet-5-5",
      content: [{ type: "text", text: JSON.stringify({ findings: [] }) }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 12, output_tokens: 4 },
    });
  });
  const body = "[仕様](https://spec.example.com/) を参照してください。";
  const review = await generateWritingSuggestion(
    {
      task: "review",
      body,
      instruction: "",
      researchLinks: true,
      model: "anthropic/claude-sonnet-5-5",
      apiKey: "test-key",
    },
    signal,
    (stage) => progress.push(stage),
  );
  expect(review).toBe("指摘なし");
  expect(progress).toEqual(["research", "draft"]);
  expect(modelInput).toEqual({
    manuscript: body,
    instruction: "",
    linkedPages: [{ url: "https://spec.example.com/", title: "Spec", excerpt: "仕様の本文" }],
  });
  expect(system).toContain("linkedPages");
});
