import { describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

const run = Date.now();
let identities = 0;
/** A distinct Apple or Google identity, as the native sign-in would return it. */
function newIdentity(provider: "apple" | "google") {
  identities += 1;
  return {
    provider,
    idToken: {
      token: api.fakeIdToken({
        sub: `${provider}-${run}-${identities}`,
        email: `person${identities}@example.com`,
      }),
    },
  };
}

let emails = 0;
const newEmail = () => `cook${++emails}-${run}@example.com`;

async function me(token: string) {
  const res = await api.clientFor(token).me.$get();
  expect(res.status).toBe(200);
  return res.json();
}

describe.skipIf(!testDatabaseUrl)("Linking a Guest (real Postgres)", () => {
  describe("to Apple or Google", () => {
    it.each(["apple", "google"] as const)("keeps the same User and Household (%s)", async (p) => {
      const token = await api.signInAsGuest();
      const before = await me(token);

      const res = await api.authPost("/link-social", { token, body: newIdentity(p) });

      expect(res.status).toBe(200);
      const after = await me(token);
      expect(after.user).toEqual({ id: before.user.id, isGuest: false });
      expect(after.household).toEqual(before.household);
    });

    it("signing in on a new device loads the linked User instead of the fresh Guest", async () => {
      const identity = newIdentity("apple");
      const first = await api.signInAsGuest();
      await api.authPost("/link-social", { token: first, body: identity });
      const original = await me(first);

      const fresh = await api.signInAsGuest();
      const freshGuest = await me(fresh);
      const linkRes = await api.authPost("/link-social", { token: fresh, body: identity });
      expect(linkRes.status).toBe(409);

      const signIn = await api.authPost("/sign-in/social", { token: fresh, body: identity });
      expect(signIn.status).toBe(200);
      const switched = signIn.headers.get("set-auth-token");
      expect(switched).toBeTruthy();
      expect(await me(switched as string)).toEqual(original);
      // The abandoned Guest and its Household are gone, nothing is merged.
      expect(await api.userExists(freshGuest.user.id)).toBe(false);
      expect(await api.householdExists(freshGuest.household.id)).toBe(false);
    });

    it("an identity that belongs to another User is refused, not merged", async () => {
      const identity = newIdentity("google");
      await api.authPost("/link-social", { token: await api.signInAsGuest(), body: identity });

      const guest = await api.signInAsGuest();
      const res = await api.authPost("/link-social", { token: guest, body: identity });

      expect(res.status).toBe(409);
      expect(await me(guest)).toMatchObject({ user: { isGuest: true } });
    });

    it("signing in with an identity nobody linked does not create a User", async () => {
      const guest = await api.signInAsGuest();
      const res = await api.authPost("/sign-in/social", {
        token: guest,
        body: newIdentity("apple"),
      });

      expect(res.status).not.toBe(200);
      expect(await me(guest)).toMatchObject({ user: { isGuest: true } });
    });
  });

  describe("to email", () => {
    async function linkEmail(token: string, email: string) {
      expect(
        (
          await api.authPost("/email-otp/request-email-change", {
            token,
            body: { newEmail: email },
          })
        ).status,
      ).toBe(200);
      const otp = api.lastEmailCode(email);
      return api.authPost("/email-otp/change-email", { token, body: { newEmail: email, otp } });
    }

    it("keeps the same User and Household", async () => {
      const token = await api.signInAsGuest();
      const before = await me(token);

      const res = await linkEmail(token, newEmail());

      expect(res.status).toBe(200);
      const after = await me(token);
      expect(after.user).toEqual({ id: before.user.id, isGuest: false });
      expect(after.household).toEqual(before.household);
    });

    it("a wrong code links nothing", async () => {
      const token = await api.signInAsGuest();
      const email = newEmail();
      await api.authPost("/email-otp/request-email-change", { token, body: { newEmail: email } });

      const res = await api.authPost("/email-otp/change-email", {
        token,
        body: { newEmail: email, otp: "000000x" },
      });

      expect(res.status).toBe(400);
      expect(await me(token)).toMatchObject({ user: { isGuest: true } });
    });

    it("signing in on a new device with a linked email loads the linked User", async () => {
      const email = newEmail();
      const first = await api.signInAsGuest();
      await linkEmail(first, email);
      const original = await me(first);

      const fresh = await api.signInAsGuest();
      const freshGuest = await me(fresh);
      const res = await linkEmail(fresh, email);
      expect(res.status).toBe(409);
      expect(await me(fresh)).toMatchObject({ user: { isGuest: true } });

      // The same code then signs in to the User the email belongs to.
      const otp = api.lastEmailCode(email);
      const signIn = await api.authPost("/sign-in/email-otp", {
        token: fresh,
        body: { email, otp },
      });
      expect(signIn.status).toBe(200);
      const switched = signIn.headers.get("set-auth-token");
      expect(await me(switched as string)).toEqual(original);
      expect(await api.userExists(freshGuest.user.id)).toBe(false);
      expect(await api.householdExists(freshGuest.household.id)).toBe(false);
    });

    it("signing in with an email nobody linked sends no code", async () => {
      const email = newEmail();
      const res = await api.authPost("/email-otp/send-verification-otp", {
        body: { email, type: "sign-in" },
      });

      expect(res.status).toBe(200);
      expect(api.emailCodeSent(email)).toBe(false);
    });
  });
});
