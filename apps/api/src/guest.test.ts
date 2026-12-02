import { describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

describe.skipIf(!testDatabaseUrl)("Guest session (real Postgres)", () => {
  it("signing in as a Guest gives a User in their own Household", async () => {
    const token = await api.signInAsGuest();

    const res = await api.clientFor(token).me.$get();

    expect(res.status).toBe(200);
    const me = await res.json();
    expect(me.user.isGuest).toBe(true);
    expect(me.user.id).toEqual(expect.any(String));
    expect(me.household.id).toEqual(expect.any(String));
  });

  it("the same token keeps the same User, like after an app restart", async () => {
    const token = await api.signInAsGuest();

    const first = await (await api.clientFor(token).me.$get()).json();
    const second = await (await api.clientFor(token).me.$get()).json();

    expect(second).toEqual(first);
  });

  it("each Guest gets a separate User and Household", async () => {
    const a = await (await api.clientFor(await api.signInAsGuest()).me.$get()).json();
    const b = await (await api.clientFor(await api.signInAsGuest()).me.$get()).json();

    expect(a.user.id).not.toBe(b.user.id);
    expect(a.household.id).not.toBe(b.household.id);
  });

  it("rejects requests without a session", async () => {
    const res = await api.client.me.$get();
    expect(res.status).toBe(401);
  });

  it("rejects requests with an unknown token", async () => {
    const res = await api.clientFor("not-a-real-token").me.$get();
    expect(res.status).toBe(401);
  });
});
