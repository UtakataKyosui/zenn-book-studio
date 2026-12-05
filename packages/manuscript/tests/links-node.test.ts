import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";

import { request } from "node:https";
import { Readable } from "node:stream";
import { EventEmitter } from "node:events";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { researchLinks } from "../src/links-node.ts";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("node:https", () => ({ request: vi.fn() }));

const lookupAll =
  vi.mocked<(hostname: string, options: { all: true }) => Promise<LookupAddress[]>>(lookup);

const signal = new AbortController().signal;
const url = "https://guide.example.com/intro";
const publicAddress = { address: "93.184.216.34", family: 4 };

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

test.each([
  "10.0.0.1",
  "127.0.0.1",
  "169.254.1.2",
  "::1",
  "::ffff:127.0.0.1",
  "fe80::1",
  "fd00::1",
])("refuses any non-public DNS answer (%s) before connecting", async (address) => {
  lookupAll.mockResolvedValue([publicAddress, { address, family: address.includes(":") ? 6 : 4 }]);
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () => new Response("not a public page", { headers: { "Content-Type": "text/plain" } }),
    ),
  );
  expect(await researchLinks(url, signal)).toEqual([{ url, unavailable: true }]);
  expect(lookup).toHaveBeenCalledWith("guide.example.com", { all: true });
  expect(request).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

function serve(statusCode: number, headers: Record<string, string>, bytes?: Uint8Array) {
  vi.mocked(request).mockImplementationOnce((...args) => {
    const [target, options, onResponse] = args as unknown as [
      URL,
      {
        lookup: (
          host: string,
          options: { all: boolean },
          cb: (error: null, addresses: object) => void,
        ) => void;
      },
      (message: unknown) => void,
    ];
    expect(target.origin).toBe("https://guide.example.com");
    const connected = vi.fn();
    options.lookup(target.hostname, { all: true }, connected);
    expect(connected).toHaveBeenCalledWith(null, [publicAddress]);
    const client = new EventEmitter();
    return Object.assign(client, {
      end: () =>
        onResponse(Object.assign(Readable.from(bytes ? [bytes] : []), { statusCode, headers })),
    }) as ReturnType<typeof request>;
  });
}

test("connects using only previously checked addresses and checks DNS again on redirect", async () => {
  lookupAll
    .mockResolvedValueOnce([publicAddress])
    .mockResolvedValueOnce([{ address: "127.0.0.1", family: 4 }]);
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () => new Response("not a public page", { headers: { "Content-Type": "text/plain" } }),
    ),
  );
  serve(302, { location: "https://other.example.com/intro" });
  expect(await researchLinks(url, signal)).toEqual([{ url, unavailable: true }]);
  expect(request).toHaveBeenCalledTimes(1);
  expect(lookup).toHaveBeenNthCalledWith(2, "other.example.com", { all: true });
});

test("decodes a Shift_JIS link excerpt using its Content-Type", async () => {
  lookupAll.mockResolvedValue([publicAddress]);
  const bytes = Uint8Array.from([0x93, 0xfa, 0x96, 0x7b]); // 日本
  const headers = { "content-type": 'text/plain; charset="Shift_JIS"' };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(bytes, { headers })),
  );
  serve(200, headers, bytes);
  expect(await researchLinks(url, signal)).toEqual([{ url, excerpt: "日本" }]);
});
