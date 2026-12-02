import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createPageFetcher, isPublicAddress, PageFetchError } from "./fetch-page.js";

describe("isPublicAddress", () => {
  it.each([
    ["93.184.215.14", true],
    ["8.8.8.8", true],
    ["2606:4700:4700::1111", true],
    ["127.0.0.1", false],
    ["10.1.2.3", false],
    ["172.20.0.1", false],
    ["192.168.1.1", false],
    ["169.254.169.254", false], // cloud metadata
    ["100.64.0.1", false],
    ["0.0.0.0", false],
    ["224.0.0.1", false],
    ["::1", false],
    ["::", false],
    ["fe80::1", false],
    ["fd00::1", false],
    ["::ffff:127.0.0.1", false],
    ["::ffff:7f00:1", false],
    ["not an ip", false],
  ])("%s → %s", (address, expected) => {
    expect(isPublicAddress(address)).toBe(expected);
  });
});

describe("createPageFetcher", () => {
  let server: Server | undefined;
  afterEach(
    () => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())),
  );

  /** A local page server; returns its base URL. */
  async function serve(handler: RequestListener): Promise<string> {
    server = createServer(handler);
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  const html = "<html><body>recipe</body></html>";
  const okPage: RequestListener = (_, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  };
  /** Lets the local test server through, as if it were a public site. */
  const allowLoopbackV4 = (address: string) => address === "127.0.0.1";

  async function failure(promise: Promise<unknown>): Promise<string> {
    try {
      await promise;
    } catch (error) {
      if (error instanceof PageFetchError) return error.reason;
      throw error;
    }
    throw new Error("expected the fetch to fail");
  }

  it("refuses private addresses, given literally or by name", async () => {
    const base = await serve(okPage);
    const fetchPage = createPageFetcher();
    expect(await failure(fetchPage(base))).toBe("blocked");
    const port = new URL(base).port;
    expect(await failure(fetchPage(`http://localhost:${port}/`))).toBe("blocked");
    expect(await failure(fetchPage("http://[::1]/"))).toBe("blocked");
  });

  it("refuses links that are not http(s)", async () => {
    const fetchPage = createPageFetcher();
    expect(await failure(fetchPage("file:///etc/passwd"))).toBe("invalid-url");
    expect(await failure(fetchPage("not a url"))).toBe("invalid-url");
  });

  it("fetches an allowed page and follows redirects", async () => {
    const base = await serve((req, res) => {
      if (req.url === "/old") {
        res.writeHead(301, { location: "/new" });
        res.end();
      } else okPage(req, res);
    });
    const page = await createPageFetcher({ isAllowedAddress: allowLoopbackV4 })(`${base}/old`);
    expect(page).toEqual({ url: `${base}/new`, html });
  });

  it("re-checks the address after a redirect", async () => {
    const base = await serve((_, res) => {
      res.writeHead(302, { location: "http://[::1]/admin" });
      res.end();
    });
    const fetchPage = createPageFetcher({ isAllowedAddress: allowLoopbackV4 });
    expect(await failure(fetchPage(base))).toBe("blocked");
  });

  it("gives up on endless redirects", async () => {
    const base = await serve((_, res) => {
      res.writeHead(302, { location: "/again" });
      res.end();
    });
    const fetchPage = createPageFetcher({ isAllowedAddress: allowLoopbackV4 });
    expect(await failure(fetchPage(base))).toBe("unreachable");
  });

  it("refuses pages over the size limit, non-HTML and error statuses", async () => {
    const base = await serve((req, res) => {
      if (req.url === "/big") {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("x".repeat(2000));
      } else if (req.url === "/pdf") {
        res.writeHead(200, { "content-type": "application/pdf" });
        res.end("%PDF");
      } else {
        res.writeHead(404, { "content-type": "text/html" });
        res.end("missing");
      }
    });
    const fetchPage = createPageFetcher({ isAllowedAddress: allowLoopbackV4, maxBytes: 1000 });
    expect(await failure(fetchPage(`${base}/big`))).toBe("too-large");
    expect(await failure(fetchPage(`${base}/pdf`))).toBe("not-html");
    expect(await failure(fetchPage(`${base}/missing`))).toBe("http-status");
  });

  it("times out on a page that never answers", async () => {
    const base = await serve(() => {});
    const fetchPage = createPageFetcher({ isAllowedAddress: allowLoopbackV4, timeoutMs: 200 });
    expect(await failure(fetchPage(base))).toBe("unreachable");
  });
});
