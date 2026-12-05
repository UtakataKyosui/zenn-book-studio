import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";

import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList } from "node:net";
import { Readable } from "node:stream";
import { researchLinks as research } from "./links.ts";

const blockedV4 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  blockedV4.addSubnet(network, prefix);

const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const blockedV6 = new BlockList();
for (const [network, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  blockedV6.addSubnet(network, prefix, "ipv6");

function isPublic({ address, family }: LookupAddress) {
  if (family === 4) return !blockedV4.check(address);
  return family === 6 && globalV6.check(address, "ipv6") && !blockedV6.check(address, "ipv6");
}

async function resolve(hostname: string, signal: AbortSignal) {
  signal.throwIfAborted();
  let abort: () => void = () => {};
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    const addresses = await Promise.race([lookup(hostname, { all: true }), cancelled]);
    if (!addresses.length || !addresses.every(isPublic)) throw Error("Non-public DNS answer");
    return addresses;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

async function fetchPinned(url: URL, init: RequestInit) {
  const signal = init.signal!;
  const addresses = await resolve(url.hostname, signal);
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise<Response>((resolve, reject) => {
    const client = request(
      url,
      {
        agent: false,
        signal,
        headers: {
          ...Object.fromEntries(new Headers(init.headers)),
          "Accept-Encoding": "identity",
        },
        // Keep the original HTTP Host and TLS hostname while skipping a second DNS lookup.
        lookup: (_host, options, done) => {
          if (options.all) done(null, addresses);
          else done(null, addresses[0].address, addresses[0].family);
        },
      },
      (message) => {
        const status = message.statusCode ?? 0;
        if (status < 200 || status > 599) {
          message.destroy();
          reject(Error("Invalid HTTP status"));
          return;
        }
        const headers = new Headers();
        for (const [name, value] of Object.entries(message.headers)) {
          for (const part of [value ?? []].flat()) headers.append(name, part);
        }
        if ([204, 205, 304].includes(status)) {
          message.resume();
          resolve(new Response(null, { status, headers }));
          return;
        }
        resolve(
          new Response(
            Readable.toWeb(message, {
              strategy: { highWaterMark: 64 * 1024, size: (chunk: Uint8Array) => chunk.byteLength },
            }) as ReadableStream<Uint8Array>,
            { status, headers },
          ),
        );
      },
    );
    client.on("error", reject);
    client.end();
  });
}

export function researchLinks(markdown: string, signal: AbortSignal) {
  return research(markdown, signal, fetchPinned);
}
