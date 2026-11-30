import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIPv4, isIPv6 } from "node:net";

/** Resolves a host name to every address it has, like `dns.promises.lookup(host, { all: true })`. */
export type HostLookup = (host: string) => Promise<{ address: string }[]>;

const resolveAll: HostLookup = (host) => dnsLookup(host, { all: true, verbatim: true });

// Addresses that reach the machine itself, its network or nothing public.
const nonPublic = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], // unspecified / "this network"
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // link-local, cloud metadata
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15], // benchmarking
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, broadcast
] as const)
  nonPublic.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of [
  ["::", 128], // unspecified
  ["::1", 128],
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const)
  nonPublic.addSubnet(network, prefix, "ipv6");

/** The IPv4 address inside an IPv4-mapped (::ffff:a.b.c.d) or NAT64 (64:ff9b::a.b.c.d) address. */
function embeddedIPv4(address: string) {
  const match = /^(?:::ffff:|64:ff9b::)(?:([\d.]+)|([\da-f]{1,4}):([\da-f]{1,4}))$/i.exec(address);
  if (!match) return undefined;
  if (match[1]) return isIPv4(match[1]) ? match[1] : undefined;
  const high = parseInt(match[2], 16);
  const low = parseInt(match[3], 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

/** Whether an IP address is on the public internet (not loopback, private, link-local, CGNAT and so on). */
export function isPublicAddress(address: string) {
  const ip = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (isIPv4(ip)) return !nonPublic.check(ip, "ipv4");
  if (!isIPv6(ip)) return false;
  const v4 = embeddedIPv4(ip);
  if (v4) return !nonPublic.check(v4, "ipv4");
  return !nonPublic.check(ip, "ipv6");
}

/**
 * Whether every address `host` resolves to is public, for `researchLinks`' `allowHost`.
 * Names like `127.0.0.1.nip.io` or a rebinding domain pass a syntax check but resolve to
 * the machine running the fetch or its network.
 *
 * This is a check before the request, not a pin: `fetch` resolves the name again, so a DNS
 * server that answers differently the second time (TTL 0 rebinding) can still slip through.
 * Closing that needs the resolved address pinned in the HTTP client's connect step.
 */
export async function publicHost(host: string, lookup: HostLookup = resolveAll) {
  const name = host.replace(/^\[|\]$/g, "");
  if (isIPv4(name) || isIPv6(name)) return isPublicAddress(name);
  try {
    const addresses = await lookup(name);
    return addresses.length > 0 && addresses.every(({ address }) => isPublicAddress(address));
  } catch {
    return false;
  }
}
