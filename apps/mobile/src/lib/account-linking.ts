type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** An Apple or Google identity from the native sign-in sheet. */
export type Identity = {
  provider: "apple" | "google";
  idToken: string;
  nonce?: string | undefined;
};

export type LinkResult = "linked" | "belongs-to-another-user";

/**
 * Links a sign-in method to the current User (ADR 0017), keeping their User and Household.
 * When the identity or email already belongs to another User, the caller asks the person and may
 * then switch to that User, which leaves this device's Guest behind.
 *
 * Calls go straight to `fetch`, not through the session's retrying fetch: a 401 here means a
 * rejected ID token, and must never be mistaken for a lost session and replace the Guest.
 */
export function createAccountLinking({
  apiUrl,
  session,
  fetch,
}: {
  apiUrl: string;
  session: { token(): Promise<string>; adopt(token: string): Promise<void> };
  fetch: Fetch;
}) {
  async function post(path: string, body: unknown): Promise<Response> {
    return fetch(`${apiUrl}/api/auth${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await session.token()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  }

  function fail(what: string, res: Response): never {
    throw new Error(`${what} failed with HTTP ${res.status}`);
  }

  function linkResult(what: string, res: Response): LinkResult {
    if (res.ok) return "linked";
    if (res.status === 409) return "belongs-to-another-user";
    fail(what, res);
  }

  /** Sends the device to the User the sign-in belongs to; the Guest it leaves is deleted. */
  async function adoptSession(what: string, res: Response): Promise<void> {
    const token = res.headers.get("set-auth-token");
    if (!res.ok || !token) fail(what, res);
    await session.adopt(token);
  }

  const idTokenBody = ({ provider, idToken, nonce }: Identity) => ({
    provider,
    idToken: { token: idToken, ...(nonce ? { nonce } : {}) },
  });

  return {
    async linkIdentity(identity: Identity): Promise<LinkResult> {
      return linkResult("Linking", await post("/link-social", idTokenBody(identity)));
    },

    async switchToIdentity(identity: Identity): Promise<void> {
      await adoptSession("Signing in", await post("/sign-in/social", idTokenBody(identity)));
    },

    /** Emails a one-time code to the address. */
    async sendEmailCode(email: string): Promise<void> {
      const res = await post("/email-otp/request-email-change", { newEmail: email });
      if (!res.ok) fail("Sending the code", res);
    },

    async linkEmail(email: string, code: string): Promise<LinkResult | "invalid-code"> {
      const res = await post("/email-otp/change-email", { newEmail: email, otp: code });
      if (res.status === 400) return "invalid-code";
      return linkResult("Linking the email", res);
    },

    async switchToEmail(email: string, code: string): Promise<void> {
      await adoptSession("Signing in", await post("/sign-in/email-otp", { email, otp: code }));
    },
  };
}
