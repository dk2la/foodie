import { describe, expect, it } from "vitest";
import { createAccountLinking } from "./account-linking";

const API = "https://api.example.com";

type Call = { path: string; auth: string | null; body: unknown };

/** Answers each auth endpoint with the given status (default 200) and records the calls. */
function fakeApi(statuses: Record<string, number> = {}, newToken = "token-linked") {
  const calls: Call[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace(`${API}/api/auth`, "");
    calls.push({
      path,
      auth: new Headers(init?.headers).get("Authorization"),
      body: JSON.parse(String(init?.body)),
    });
    const status = statuses[path] ?? 200;
    const headers =
      path.startsWith("/sign-in") && status === 200 ? { "set-auth-token": newToken } : undefined;
    return new Response("{}", { status, headers });
  };
  return { fetch, calls };
}

function setup(statuses?: Record<string, number>) {
  const server = fakeApi(statuses);
  const adopted: string[] = [];
  const linking = createAccountLinking({
    apiUrl: API,
    session: { token: async () => "token-guest", adopt: async (t) => void adopted.push(t) },
    fetch: server.fetch,
  });
  return { linking, calls: server.calls, adopted };
}

const apple = { provider: "apple" as const, idToken: "id-token", nonce: "n-1" };

describe("createAccountLinking", () => {
  it("links an Apple identity to the current session", async () => {
    const { linking, calls } = setup();

    expect(await linking.linkIdentity(apple)).toBe("linked");
    expect(calls).toEqual([
      {
        path: "/link-social",
        auth: "Bearer token-guest",
        body: { provider: "apple", idToken: { token: "id-token", nonce: "n-1" } },
      },
    ]);
  });

  it("reports an identity that belongs to another User", async () => {
    const { linking } = setup({ "/link-social": 409 });

    expect(await linking.linkIdentity(apple)).toBe("belongs-to-another-user");
  });

  it("a rejected ID token is an error and never drops the Guest's session", async () => {
    const { linking, adopted } = setup({ "/link-social": 401 });

    await expect(linking.linkIdentity(apple)).rejects.toThrow("401");
    expect(adopted).toEqual([]);
  });

  it("switching to the identity's User adopts that User's session", async () => {
    const { linking, calls, adopted } = setup();

    await linking.switchToIdentity(apple);

    expect(calls[0]).toMatchObject({ path: "/sign-in/social", auth: "Bearer token-guest" });
    expect(adopted).toEqual(["token-linked"]);
  });

  it("links an email with the emailed code", async () => {
    const { linking, calls } = setup();

    await linking.sendEmailCode("cook@example.com");
    expect(await linking.linkEmail("cook@example.com", "123456")).toBe("linked");

    expect(calls.map((c) => [c.path, c.body])).toEqual([
      ["/email-otp/request-email-change", { newEmail: "cook@example.com" }],
      ["/email-otp/change-email", { newEmail: "cook@example.com", otp: "123456" }],
    ]);
  });

  it("tells a wrong code from an email that belongs to another User", async () => {
    expect(await setup({ "/email-otp/change-email": 400 }).linking.linkEmail("a@b.co", "1")).toBe(
      "invalid-code",
    );
    expect(await setup({ "/email-otp/change-email": 409 }).linking.linkEmail("a@b.co", "1")).toBe(
      "belongs-to-another-user",
    );
  });

  it("switching to the email's User signs in with the same code", async () => {
    const { linking, calls, adopted } = setup();

    await linking.switchToEmail("cook@example.com", "123456");

    expect(calls[0]).toMatchObject({
      path: "/sign-in/email-otp",
      body: { email: "cook@example.com", otp: "123456" },
    });
    expect(adopted).toEqual(["token-linked"]);
  });
});
