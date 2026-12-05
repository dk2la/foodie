import { describe, expect, it } from "vitest";
import { createGuestSession, type TokenStore } from "./guest-session";

const API = "https://api.example.com";

function memoryStore(initial: string | null = null): TokenStore & { value: string | null } {
  return {
    value: initial,
    async get() {
      return this.value;
    },
    async set(token) {
      this.value = token;
    },
    async clear() {
      this.value = null;
    },
  };
}

/** A tiny stand-in for the API: hands out Guest tokens and knows which are valid. */
function fakeApi() {
  const valid = new Set<string>();
  const seenAuth: (string | null)[] = [];
  let guests = 0;
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === `${API}/api/auth/sign-in/anonymous` && init?.method === "POST") {
      guests += 1;
      const token = `token-${guests}`;
      valid.add(token);
      return new Response("{}", { headers: { "set-auth-token": token } });
    }
    const auth = new Headers(init?.headers).get("Authorization");
    seenAuth.push(auth);
    const ok = auth?.startsWith("Bearer ") && valid.has(auth.slice(7));
    return new Response("{}", { status: ok ? 200 : 401 });
  };
  return {
    fetch,
    seenAuth,
    valid,
    get guests() {
      return guests;
    },
  };
}

describe("createGuestSession", () => {
  it("on first launch signs in as a Guest, keeps the token and sends it", async () => {
    const server = fakeApi();
    const store = memoryStore();
    const session = createGuestSession({ apiUrl: API, store, fetch: server.fetch });

    const res = await session.fetch(`${API}/me`);

    expect(res.status).toBe(200);
    expect(server.guests).toBe(1);
    expect(store.value).toBe("token-1");
    expect(server.seenAuth).toEqual(["Bearer token-1"]);
  });

  it("after a restart reuses the stored token instead of creating another Guest", async () => {
    const server = fakeApi();
    const store = memoryStore();
    await createGuestSession({ apiUrl: API, store, fetch: server.fetch }).fetch(`${API}/me`);

    const restarted = createGuestSession({ apiUrl: API, store, fetch: server.fetch });
    await restarted.fetch(`${API}/me`);

    expect(server.guests).toBe(1);
    expect(server.seenAuth).toEqual(["Bearer token-1", "Bearer token-1"]);
  });

  it("creates only one Guest when several calls start at once", async () => {
    const server = fakeApi();
    const session = createGuestSession({ apiUrl: API, store: memoryStore(), fetch: server.fetch });

    await Promise.all([session.fetch(`${API}/me`), session.fetch(`${API}/health`)]);

    expect(server.guests).toBe(1);
  });

  it("keeps headers the caller set", async () => {
    let seen: Headers | undefined;
    const session = createGuestSession({
      apiUrl: API,
      store: memoryStore("token-x"),
      fetch: async (_input, init) => {
        seen = new Headers(init?.headers);
        return new Response("{}");
      },
    });

    await session.fetch(`${API}/me`, { headers: { "Content-Type": "application/json" } });

    expect(seen?.get("Content-Type")).toBe("application/json");
    expect(seen?.get("Authorization")).toBe("Bearer token-x");
  });

  it("when the API no longer knows the token, starts a new Guest and retries once", async () => {
    const server = fakeApi();
    const store = memoryStore("token-gone");
    const session = createGuestSession({ apiUrl: API, store, fetch: server.fetch });

    const res = await session.fetch(`${API}/me`);

    expect(res.status).toBe(200);
    expect(store.value).toBe("token-1");
    expect(server.seenAuth).toEqual(["Bearer token-gone", "Bearer token-1"]);
  });

  it("after switching to another User, sends that User's token from then on", async () => {
    const server = fakeApi();
    const store = memoryStore();
    const session = createGuestSession({ apiUrl: API, store, fetch: server.fetch });
    await session.fetch(`${API}/me`);
    server.valid.add("token-linked");

    await session.adopt("token-linked");
    await session.fetch(`${API}/me`);

    expect(store.value).toBe("token-linked");
    expect(server.seenAuth).toEqual(["Bearer token-1", "Bearer token-linked"]);
  });

  it("after a reset, the next call starts a fresh Guest", async () => {
    const server = fakeApi();
    const store = memoryStore();
    const session = createGuestSession({ apiUrl: API, store, fetch: server.fetch });
    await session.fetch(`${API}/me`);

    await session.reset();
    await session.fetch(`${API}/me`);

    expect(server.guests).toBe(2);
    expect(store.value).toBe("token-2");
    expect(server.seenAuth).toEqual(["Bearer token-1", "Bearer token-2"]);
  });

  it("sends the same session through another fetch, e.g. a streaming one", async () => {
    const server = fakeApi();
    const store = memoryStore();
    const session = createGuestSession({ apiUrl: API, store, fetch: server.fetch });
    await session.fetch(`${API}/me`);
    const streamed: string[] = [];
    const streaming = session.fetchWith((input, init) => {
      streamed.push(String(input));
      return server.fetch(input, init);
    });

    const res = await streaming(`${API}/conversations`);

    expect(res.status).toBe(200);
    expect(streamed).toEqual([`${API}/conversations`]);
    expect(server.guests).toBe(1);
    expect(server.seenAuth).toEqual(["Bearer token-1", "Bearer token-1"]);
  });
});
