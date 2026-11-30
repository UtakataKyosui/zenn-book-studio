import { afterEach, expect, test, vi } from "vite-plus/test";
import { isPublicAddress, publicHost } from "@utakatakyosui/zenn-book-core/hosts";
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

// Stands in for DNS: names that look public but resolve to this machine or its network.
const addresses: Record<string, string[]> = {
  "docs.example.com": ["93.184.215.14", "2606:2800:21f:cb07:6820:80da:af6b:8b2c"],
  "127.0.0.1.nip.io": ["127.0.0.1"],
  "localtest.me": ["::1"],
  "router.example.com": ["192.168.1.1"],
  "metadata.example.com": ["169.254.169.254"],
  "mixed.example.com": ["93.184.215.14", "10.0.0.8"],
  "mapped.example.com": ["::ffff:7f00:1"],
};
const lookup = async (host: string) => {
  const found = addresses[host];
  if (!found) throw Object.assign(Error("not found"), { code: "ENOTFOUND" });
  return found.map((address) => ({ address }));
};

test("addresses on the machine, the LAN, CGNAT or nowhere are not public", () => {
  for (const address of [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.0.10",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::",
    "::1",
    "fe80::1",
    "fd12:3456::1",
    "fc00::1",
    "::ffff:127.0.0.1",
    "::ffff:a00:1",
    "[::1]",
    "not-an-ip",
  ])
    expect(isPublicAddress(address), address).toBe(false);
  for (const address of ["93.184.215.14", "172.32.0.1", "100.128.0.1", "2606:4700::1111"])
    expect(isPublicAddress(address), address).toBe(true);
});

test("hosts are public only when every address they resolve to is", async () => {
  expect(await publicHost("docs.example.com", lookup)).toBe(true);
  for (const host of [
    "127.0.0.1.nip.io",
    "localtest.me",
    "router.example.com",
    "metadata.example.com",
    "mixed.example.com",
    "mapped.example.com",
    "missing.example.com",
  ])
    expect(await publicHost(host, lookup), host).toBe(false);
  expect(await publicHost("[::1]", lookup)).toBe(false);
});

test("hosts that resolve to private addresses are never requested, redirects included", async () => {
  const requested: string[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = new Request(input).url;
    requested.push(url);
    if (url === "https://docs.example.com/hop")
      return new Response(null, {
        status: 302,
        headers: { Location: "http://localtest.me/admin" },
      });
    return new Response("<title>Doc</title><p>本文</p>", {
      headers: { "Content-Type": "text/html" },
    });
  });
  const pages = await researchLinks(
    [
      "[a](https://docs.example.com/guide)",
      "[b](http://127.0.0.1.nip.io:8080/)",
      "[c](https://router.example.com/)",
      "[d](https://docs.example.com/hop)",
      "[e](https://metadata.example.com/latest)",
    ].join(" "),
    signal,
    { allowHost: (host) => publicHost(host, lookup) },
  );
  expect(pages).toEqual([
    { url: "https://docs.example.com/guide", title: "Doc", excerpt: "本文" },
    { url: "http://127.0.0.1.nip.io:8080/", unavailable: true },
    { url: "https://router.example.com/", unavailable: true },
    { url: "https://docs.example.com/hop", unavailable: true },
    { url: "https://metadata.example.com/latest", unavailable: true },
  ]);
  expect(requested).toEqual(["https://docs.example.com/guide", "https://docs.example.com/hop"]);
});

test("writing assist checks hosts with the request's allowHost before fetching links", async () => {
  const requested: string[] = [];
  let modelInput: { linkedPages?: unknown } = {};
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url !== "https://api.anthropic.com/v1/messages") {
      requested.push(request.url);
      return new Response("secret", { headers: { "Content-Type": "text/plain" } });
    }
    const sent = (await request.json()) as { messages: { content: { text: string }[] }[] };
    modelInput = JSON.parse(sent.messages[0].content[0].text);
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
  await generateWritingSuggestion(
    {
      task: "review",
      body: "[管理画面](http://127.0.0.1.nip.io/admin) を参照してください。",
      instruction: "",
      researchLinks: true,
      model: "anthropic/claude-sonnet-5-5",
      apiKey: "test-key",
      allowHost: (host) => publicHost(host, lookup),
    },
    signal,
  );
  expect(requested).toEqual([]);
  expect(modelInput.linkedPages).toEqual([
    { url: "http://127.0.0.1.nip.io/admin", unavailable: true },
  ]);
});
