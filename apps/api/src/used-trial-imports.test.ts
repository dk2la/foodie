import { schema } from "@foodie/db";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { TRIAL_IMPORTS } from "./ai-import/trial-imports.js";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

// Used Trial Imports outlive account deletion under a one-way hash of each linked sign-in
// (ADR 0068), so deleting the account and signing in again gives no new Trial Imports.

const api = createTestApi();

const run = Date.now();
let made = 0;
function newIdentity(provider: "apple" | "google") {
  made += 1;
  const sub = `${provider}-trial-${run}-${made}`;
  return {
    sub,
    body: { provider, idToken: { token: api.fakeIdToken({ sub, email: `t${made}@example.com` }) } },
  };
}
const newEmail = () => `trial${++made}-${run}@example.com`;

async function me(token: string) {
  const res = await api.clientFor(token).me.$get();
  expect(res.status).toBe(200);
  return (await res.json()).user;
}

async function useTrialImports(token: string, used: number) {
  const { id } = await me(token);
  await api.db.update(schema.users).set({ trialImportsUsed: used }).where(eq(schema.users.id, id));
}

async function deleteAccount(token: string) {
  expect((await api.clientFor(token).me.$delete()).status).toBe(200);
}

async function linkEmail(token: string, email: string) {
  await api.authPost("/email-otp/request-email-change", { token, body: { newEmail: email } });
  // The code goes to the email as stored, lowercased.
  const otp = api.lastEmailCode(email.toLowerCase());
  const res = await api.authPost("/email-otp/change-email", {
    token,
    body: { newEmail: email, otp },
  });
  expect(res.status).toBe(200);
}

describe.skipIf(!testDatabaseUrl)(
  "Used Trial Imports across account deletion (real Postgres)",
  () => {
    it.each(["apple", "google"] as const)(
      "a new Guest linking the same %s identity gets the used Trial Imports back as used",
      async (provider) => {
        const identity = newIdentity(provider);
        const first = await api.signInAsGuest();
        expect(
          (await api.authPost("/link-social", { token: first, body: identity.body })).status,
        ).toBe(200);
        await useTrialImports(first, 3);
        await deleteAccount(first);

        const again = await api.signInAsGuest();
        expect((await me(again)).trialImportsLeft).toBe(TRIAL_IMPORTS);
        expect(
          (await api.authPost("/link-social", { token: again, body: identity.body })).status,
        ).toBe(200);

        expect((await me(again)).trialImportsLeft).toBe(TRIAL_IMPORTS - 3);
      },
    );

    it("remembers them for the email sign-in, whatever its case", async () => {
      const email = newEmail();
      const first = await api.signInAsGuest();
      await linkEmail(first, email);
      await useTrialImports(first, TRIAL_IMPORTS);
      await deleteAccount(first);

      const again = await api.signInAsGuest();
      await linkEmail(again, email.toUpperCase());

      expect((await me(again)).trialImportsLeft).toBe(0);
    });

    it("keeps the higher count when the new User has used more", async () => {
      const identity = newIdentity("apple");
      const first = await api.signInAsGuest();
      await api.authPost("/link-social", { token: first, body: identity.body });
      await useTrialImports(first, 1);
      await deleteAccount(first);

      const again = await api.signInAsGuest();
      await useTrialImports(again, 4);
      await api.authPost("/link-social", { token: again, body: identity.body });

      expect((await me(again)).trialImportsLeft).toBe(TRIAL_IMPORTS - 4);
    });

    it("keeps only a hash of the sign-in, never the identity itself", async () => {
      const identity = newIdentity("google");
      const first = await api.signInAsGuest();
      await api.authPost("/link-social", { token: first, body: identity.body });
      await useTrialImports(first, 2);
      await deleteAccount(first);

      const rows = await api.db.select().from(schema.usedTrialImports);
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row.identityHash).toMatch(/^[0-9a-f]{64}$/);
        expect(row.identityHash).not.toContain(identity.sub);
      }
    });

    it("keeps nothing for a Guest who never linked a sign-in", async () => {
      const before = await api.db.select().from(schema.usedTrialImports);
      const guest = await api.signInAsGuest();
      await useTrialImports(guest, 2);
      await deleteAccount(guest);

      expect(await api.db.select().from(schema.usedTrialImports)).toHaveLength(before.length);
      expect((await me(await api.signInAsGuest())).trialImportsLeft).toBe(TRIAL_IMPORTS);
    });
  },
);
