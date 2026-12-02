import { describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

async function newGuest() {
  return api.clientFor(await api.signInAsGuest());
}

describe.skipIf(!testDatabaseUrl)("User language (real Postgres)", () => {
  it("is null until the app saves one", async () => {
    const client = await newGuest();

    const me = await (await client.me.$get()).json();

    expect(me.user.language).toBeNull();
  });

  it("is saved to the User and read back by /me", async () => {
    const client = await newGuest();

    const res = await client.me.language.$put({
      json: { language: "de", changedAt: new Date().toISOString() },
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ language: "de" });
    const me = await (await client.me.$get()).json();
    expect(me.user.language).toBe("de");
  });

  it("last write wins: an older edit replayed later does not overwrite a newer one", async () => {
    const client = await newGuest();
    const earlier = new Date(Date.now() - 60_000).toISOString();
    const later = new Date().toISOString();

    await client.me.language.$put({ json: { language: "fr", changedAt: later } });
    const res = await client.me.language.$put({ json: { language: "es", changedAt: earlier } });

    expect(await res.json()).toEqual({ language: "fr" });
    expect((await (await client.me.$get()).json()).user.language).toBe("fr");
  });

  it("a newer edit replaces an older one", async () => {
    const client = await newGuest();
    const earlier = new Date(Date.now() - 60_000).toISOString();

    await client.me.language.$put({ json: { language: "fr", changedAt: earlier } });
    await client.me.language.$put({
      json: { language: "ko", changedAt: new Date().toISOString() },
    });

    expect((await (await client.me.$get()).json()).user.language).toBe("ko");
  });

  it("an edit from a device clock set in the future does not block later edits", async () => {
    const client = await newGuest();
    const future = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

    await client.me.language.$put({ json: { language: "it", changedAt: future } });
    await client.me.language.$put({
      json: { language: "pt", changedAt: new Date().toISOString() },
    });

    expect((await (await client.me.$get()).json()).user.language).toBe("pt");
  });

  it("each User has their own language", async () => {
    const a = await newGuest();
    const b = await newGuest();

    await a.me.language.$put({ json: { language: "ru", changedAt: new Date().toISOString() } });

    expect((await (await b.me.$get()).json()).user.language).toBeNull();
  });

  it("rejects an unsupported language or a missing timestamp", async () => {
    const client = await newGuest();

    const badLanguage = await client.me.language.$put({
      // @ts-expect-error: not a UI language
      json: { language: "xx", changedAt: new Date().toISOString() },
    });
    const badTime = await client.me.language.$put({
      json: { language: "en", changedAt: "yesterday" },
    });

    expect(badLanguage.status).toBe(400);
    expect(badTime.status).toBe(400);
  });

  it("rejects requests without a session", async () => {
    const res = await api.client.me.language.$put({
      json: { language: "en", changedAt: new Date().toISOString() },
    });
    expect(res.status).toBe(401);
  });
});
