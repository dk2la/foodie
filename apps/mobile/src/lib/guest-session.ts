/** Where the session token lives between launches (secure storage in the app). */
export type TokenStore = {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
};

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * The device's session with the API (ADR 0003, Guest first).
 * The first call without a stored token silently creates a Guest; the token is kept in `store`
 * and sent as a Bearer token on every call. If the API rejects the token, a new Guest is created
 * and the call retried once.
 */
export function createGuestSession({
  apiUrl,
  store,
  fetch: baseFetch,
}: {
  apiUrl: string;
  store: TokenStore;
  fetch: Fetch;
}) {
  let pending: Promise<string> | null = null;

  async function signInAsGuest(): Promise<string> {
    const res = await baseFetch(`${apiUrl}/api/auth/sign-in/anonymous`, { method: "POST" });
    const token = res.headers.get("set-auth-token");
    if (!res.ok || !token) throw new Error(`Guest sign-in failed with HTTP ${res.status}`);
    await store.set(token);
    return token;
  }

  /** The stored token, or a new Guest's. Concurrent callers share one sign-in. */
  function token(): Promise<string> {
    pending ??= (async () => (await store.get()) ?? (await signInAsGuest()))().catch((error) => {
      pending = null;
      throw error;
    });
    return pending;
  }

  /** `fetch` over another fetch, e.g. one that can stream; it shares this session. */
  function fetchWith(fetch: Fetch): Fetch {
    function send(input: RequestInfo | URL, init: RequestInit | undefined, bearer: string) {
      const headers = new Headers(init?.headers);
      headers.set("Authorization", `Bearer ${bearer}`);
      return fetch(input, { ...init, headers });
    }

    return async (input, init) => {
      const current = await token();
      const res = await send(input, init, current);
      if (res.status !== 401) return res;

      // Only the first caller to see this token rejected starts a new Guest.
      if (pending && (await pending) === current) {
        await store.clear();
        pending = null;
      }
      return send(input, init, await token());
    };
  }

  /** Continues as another User, e.g. after the person chose to switch to their linked account. */
  async function adopt(newToken: string): Promise<void> {
    await store.set(newToken);
    pending = Promise.resolve(newToken);
  }

  /** Forgets the current User's token, e.g. after account deletion; the next call starts a new Guest. */
  async function reset(): Promise<void> {
    pending = null;
    await store.clear();
  }

  return { token, adopt, fetch: fetchWith(baseFetch), fetchWith, reset };
}
