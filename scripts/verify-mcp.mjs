import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";

const [command, root, ...args] = process.argv.slice(2);
const child = spawn(command, [...args, root], { stdio: ["pipe", "pipe", "inherit"] });
const lines = createInterface({ input: child.stdout });
const responses = lines[Symbol.asyncIterator]();
const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
let nextId = 0;

function send(message) {
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
}

async function call(method, params = {}) {
  const id = ++nextId;
  send({ id, method, params });
  while (true) {
    const { done, value } = await responses.next();
    if (done) throw Error(`MCP server stopped before answering ${method}`);
    const response = JSON.parse(value);
    if (response.id !== id) continue;
    assert.ifError(response.error);
    return response.result;
  }
}

async function tool(name, args = {}) {
  const result = await call("tools/call", { name, arguments: args });
  assert.ok(!result.isError, JSON.stringify(result.content));
  return result.structuredContent;
}

try {
  await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "verify-packages", version: "1" },
  });
  send({ method: "notifications/initialized" });

  const id = "books/demo/intro.md";
  const path = join(root, id);
  const original = await readFile(path, "utf8");
  const listing = await tool("list_manuscripts");
  assert.ok(JSON.stringify(listing).includes(id));

  const prompt = await call("prompts/get", {
    name: "rewrite_manuscript",
    arguments: { id },
  });
  assert.ok(prompt.messages.length > 0);
  const prepared = await tool("start_writing_assist", { id, task: "rewrite" });
  assert.ok(prepared.revision);
  assert.match(prepared.manuscript, /zenn-preserved/);
  assert.doesNotMatch(prepared.manuscript, /title:/);

  const valid = await tool("propose_manuscript_update", {
    id,
    task: "rewrite",
    suggestion: prepared.manuscript.replace("本文", "推敲後の本文"),
    revision: prepared.revision,
    blocks: prepared.preservedBlocks,
  });
  assert.equal(valid.ok, true);
  assert.ok(valid.proposedSource.startsWith("---\ntitle: 章\n---\n"));
  const body = valid.proposedSource.slice("---\ntitle: 章\n---\n".length);
  assert.deepEqual(body.split("\n").filter(Boolean), [
    "推敲後の本文",
    ":::message",
    "注意書き",
    ":::",
  ]);

  const invalid = await tool("propose_manuscript_update", {
    id,
    task: "rewrite",
    suggestion: "推敲後の本文",
    revision: prepared.revision,
    blocks: prepared.preservedBlocks,
  });
  assert.equal(invalid.ok, false);
  assert.equal(await readFile(path, "utf8"), original);
  console.log(`${command} ${args.join(" ")}: MCP rewrite workflow ok`);
} finally {
  clearTimeout(timer);
  lines.close();
  child.stdin.destroy();
  child.kill();
}
