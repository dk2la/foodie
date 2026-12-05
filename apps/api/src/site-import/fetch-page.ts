import dns from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent, fetch } from "undici";

// Fetches a user-given page for Site Import without letting the link reach our own network
// (SSRF): only http(s), only public addresses (checked on every connection, so DNS answers
// and redirects can't sneak past), a time limit and a size limit.

export type FetchedPage = { /** Final URL after redirects. */ url: string; html: string };
export type PageFetcher = (url: string) => Promise<FetchedPage>;

export type PageFetchFailure =
  | "invalid-url"
  | "blocked"
  | "unreachable"
  | "http-status"
  | "not-html"
  | "too-large";

export class PageFetchError extends Error {
  constructor(readonly reason: PageFetchFailure) {
    super(`The page could not be fetched: ${reason}`);
  }
}

class BlockedAddressError extends Error {}

// Separate lists: one BlockList would match every IPv4 address against the IPv4-mapped range.
const NOT_PUBLIC_V4 = new BlockList();
const NOT_PUBLIC_V6 = new BlockList();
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
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  NOT_PUBLIC_V4.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  // IPv4-mapped and NAT64 addresses can hide a private IPv4 address.
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  NOT_PUBLIC_V6.addSubnet(network, prefix, "ipv6");
}

/** True for an IP address on the public internet; false for private, loopback, link-local etc. */
export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (!version) return false;
  return version === 4
    ? !NOT_PUBLIC_V4.check(address, "ipv4")
    : !NOT_PUBLIC_V6.check(address, "ipv6");
}

export type PageFetcherOptions = {
  /** Which resolved addresses may be connected to. Tests let a local server through. */
  isAllowedAddress?: (address: string) => boolean;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
};

export function createPageFetcher({
  isAllowedAddress = isPublicAddress,
  timeoutMs = 10_000,
  maxBytes = 3 * 1024 * 1024,
  maxRedirects = 5,
}: PageFetcherOptions = {}): PageFetcher {
  // Every connection resolves its host name through this check, so a name that resolves to a
  // private address is refused right before connecting, with no window for DNS rebinding.
  const lookup: LookupFunction = (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, "", 0);
      if (!addresses.length || addresses.some((a) => !isAllowedAddress(a.address))) {
        return callback(new BlockedAddressError(hostname), "", 0);
      }
      if (options.all)
        return (callback as (e: null, a: dns.LookupAddress[]) => void)(null, addresses);
      const [first] = addresses as [dns.LookupAddress];
      callback(null, first.address, first.family);
    });
  };
  const dispatcher = new Agent({ connect: { lookup, timeout: timeoutMs } });

  return async (raw) => {
    let url = parseUrl(raw);
    const signal = AbortSignal.timeout(timeoutMs);
    for (let redirects = 0; ; redirects++) {
      // A literal IP skips the lookup, so it is checked here.
      const host = url.hostname.replace(/^\[|\]$/g, "");
      if (isIP(host) && !isAllowedAddress(host)) throw new PageFetchError("blocked");

      let response: Awaited<ReturnType<typeof fetch>>;
      try {
        response = await fetch(url, {
          dispatcher,
          redirect: "manual",
          signal,
          headers: {
            accept: "text/html,application/xhtml+xml",
            "user-agent": "Mozilla/5.0 (compatible; FoodieRecipeImport/1.0)",
          },
        });
      } catch (error) {
        throw new PageFetchError(causedByBlock(error) ? "blocked" : "unreachable");
      }

      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        if (redirects >= maxRedirects) throw new PageFetchError("unreachable");
        url = parseUrl(new URL(location, url).href);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new PageFetchError("http-status");
      }
      const type = response.headers.get("content-type") ?? "";
      if (type && !/html/i.test(type)) {
        await response.body?.cancel();
        throw new PageFetchError("not-html");
      }
      const bytes = await readLimited(response.body, maxBytes);
      return { url: url.href, html: decode(bytes, type) };
    }
  };
}

function parseUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new PageFetchError("invalid-url");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new PageFetchError("invalid-url");
  }
  url.username = "";
  url.password = "";
  return url;
}

function causedByBlock(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (e instanceof BlockedAddressError) return true;
  }
  return false;
}

async function readLimited(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Uint8Array> {
  if (!body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of body) {
      size += chunk.byteLength;
      if (size > maxBytes) {
        await body.cancel().catch(() => {});
        throw new PageFetchError("too-large");
      }
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof PageFetchError) throw error;
    throw new PageFetchError("unreachable");
  }
  return Buffer.concat(chunks);
}

function decode(bytes: Uint8Array, contentType: string): string {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
