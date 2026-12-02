import { randomUUID } from "node:crypto";
import { schema } from "@foodie/db";
import type { AiImportAnswer } from "@foodie/shared";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { expoPushSender, type PushMessage } from "./push.js";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const MESSAGE: PushMessage = {
  title: "Recipe imported",
  body: "“Pancakes” is ready to review.",
  url: "/imports/drafts/1",
  channelId: "imports",
  type: "importReady",
};

describe("expoPushSender", () => {
  function fakeExpo(answer: (body: unknown[]) => unknown) {
    const requests: { headers: Headers; body: unknown[] }[] = [];
    const fetchFn = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as unknown[];
      requests.push({ headers: new Headers(init.headers), body });
      return Response.json(answer(body));
    }) as typeof fetch;
    return { requests, fetchFn };
  }

  it("sends one message per token with the route to open, in batches of 100", async () => {
    const expo = fakeExpo((body) => ({ data: body.map(() => ({ status: "ok", id: "x" })) }));
    const tokens = Array.from({ length: 150 }, (_, i) => `ExponentPushToken[${i}]`);

    const results = await expoPushSender({}, expo.fetchFn)(tokens, MESSAGE);

    expect(results).toEqual(tokens.map(() => "ok"));
    expect(expo.requests.map((r) => r.body.length)).toEqual([100, 50]);
    expect(expo.requests[0]?.body[0]).toEqual({
      to: "ExponentPushToken[0]",
      title: MESSAGE.title,
      body: MESSAGE.body,
      data: { url: MESSAGE.url },
      sound: "default",
      channelId: "imports",
    });
    expect(expo.requests[0]?.headers.get("authorization")).toBeNull();
  });

  it("reports devices that are no longer registered and sends the access token", async () => {
    const expo = fakeExpo(() => ({
      data: [
        { status: "error", message: "gone", details: { error: "DeviceNotRegistered" } },
        { status: "error", message: "too big", details: { error: "MessageTooBig" } },
      ],
    }));

    const results = await expoPushSender({ accessToken: "secret" }, expo.fetchFn)(
      ["ExponentPushToken[a]", "ExponentPushToken[b]"],
      MESSAGE,
    );

    expect(results).toEqual(["unregistered", "error"]);
    expect(expo.requests[0]?.headers.get("authorization")).toBe("Bearer secret");
  });
});

const api = createTestApi();

const PANCAKES: AiImportAnswer = {
  recipe: {
    title: "Блины",
    description: "",
    author: null,
    servings: 4,
    prepMinutes: null,
    cookMinutes: null,
    totalMinutes: null,
    cuisine: null,
    ingredientGroups: [
      {
        name: null,
        ingredients: [
          { line: "500 мл молока", name: "молоко", amount: 500, unit: "ml", note: null },
        ],
      },
    ],
    steps: [{ text: "Жарить.", timerSeconds: null, ingredientNumbers: [1] }],
  },
};

describe.skipIf(!testDatabaseUrl)("Push notifications for AI Import (real Postgres)", () => {
  beforeEach(() => {
    api.ai.reset();
    api.importQueue.pending.length = 0;
    api.push.unregistered.clear();
    api.push.failWith = null;
    api.ai.answerWith(() => PANCAKES);
  });

  /** A Pro Guest with one device registered for push. */
  async function proGuestWithDevice() {
    const token = await api.signInAsGuest();
    const client = api.clientFor(token);
    const userId = (await (await client.me.$get()).json()).user.id;
    const res = await api.sendRevenueCatEvent({
      id: `evt-push-${userId}`,
      type: "INITIAL_PURCHASE",
      app_user_id: userId,
      entitlement_ids: ["pro"],
      event_timestamp_ms: Date.now(),
      expiration_at_ms: Date.now() + 30 * 24 * 60 * 60 * 1000,
    });
    expect(res.status).toBe(200);
    const device = `ExponentPushToken[${randomUUID()}]`;
    expect((await client["push-tokens"].$put({ json: { token: device } })).status).toBe(204);
    return { client, userId, device };
  }

  function pushesTo(device: string) {
    return api.push.sent.filter((p) => p.token === device).map((p) => p.message);
  }

  async function importText(client: ReturnType<typeof api.clientFor>, language = "ru") {
    const res = await client.imports.ai.text.$post(
      { json: { text: "Блины: 500 мл молока. Жарить." } },
      { headers: { "Accept-Language": language } },
    );
    expect(res.status).toBe(202);
    if (res.status !== 202) throw new Error("unreachable");
    const job = await res.json();
    await api.importQueue.runAll();
    const read = await client.imports.ai.jobs[":id"].$get({ param: { id: job.id } });
    if (read.status !== 200) throw new Error("unreachable");
    return read.json();
  }

  it("pushes a ready import in the UI language, opening its Import Draft", async () => {
    const { client, device } = await proGuestWithDevice();

    const job = await importText(client);

    expect(job.status).toBe("ready");
    expect(pushesTo(device)).toEqual([
      {
        title: "Рецепт импортирован",
        body: "«Блины» готов к проверке.",
        url: `/imports/drafts/${job.draftId}`,
        channelId: "imports",
        type: "importReady",
      },
    ]);
  });

  it("pushes a failed import, opening Recipes", async () => {
    const { client, device } = await proGuestWithDevice();
    api.ai.answerWith(() => ({ recipe: null }));

    const job = await importText(client, "en");

    expect(job.status).toBe("failed");
    expect(pushesTo(device)).toEqual([
      {
        title: "Import didn't work",
        body: "We couldn't get a recipe from it. Open Foodie to see why.",
        url: "/recipes",
        channelId: "imports",
        type: "importReady",
      },
    ]);
  });

  it("pushes nothing when the User turned import notifications off", async () => {
    const { client, device } = await proGuestWithDevice();
    const settings = await (await client["notification-settings"].$get()).json();
    await client["notification-settings"].$put({ json: { ...settings, importReady: false } });

    const job = await importText(client);

    expect(job.status).toBe("ready");
    expect(pushesTo(device)).toEqual([]);
  });

  it("pushes once, even when the job is delivered again", async () => {
    const { client, device } = await proGuestWithDevice();
    const res = await client.imports.ai.text.$post({ json: { text: "Блины" } });
    if (res.status !== 202) throw new Error("unreachable");
    const { id } = await res.json();
    api.importQueue.pending.push(id);

    await api.importQueue.runAll();

    expect(pushesTo(device)).toHaveLength(1);
  });

  it("forgets a device the push service no longer knows", async () => {
    const { client, userId, device } = await proGuestWithDevice();
    api.push.unregistered.add(device);

    await importText(client);

    const rows = await api.db
      .select()
      .from(schema.pushTokens)
      .where(eq(schema.pushTokens.userId, userId));
    expect(rows).toEqual([]);
  });

  it("finishes the job when the push service is down", async () => {
    const { client } = await proGuestWithDevice();
    api.push.failWith = new Error("Expo Push answered 503");

    expect((await importText(client)).status).toBe("ready");
  });

  it("moves a device to the User who registered it last, and unregisters it", async () => {
    const first = await proGuestWithDevice();
    const second = api.clientFor(await api.signInAsGuest());
    const secondId = (await (await second.me.$get()).json()).user.id;

    await second["push-tokens"].$put({ json: { token: first.device } });
    const [row] = await api.db
      .select()
      .from(schema.pushTokens)
      .where(eq(schema.pushTokens.token, first.device));
    expect(row?.userId).toBe(secondId);

    // Only the User it is registered for can remove it.
    await first.client["push-tokens"].$delete({ json: { token: first.device } });
    expect(
      await api.db
        .select()
        .from(schema.pushTokens)
        .where(eq(schema.pushTokens.token, first.device)),
    ).toHaveLength(1);
    expect((await second["push-tokens"].$delete({ json: { token: first.device } })).status).toBe(
      204,
    );
    expect(
      await api.db
        .select()
        .from(schema.pushTokens)
        .where(eq(schema.pushTokens.token, first.device)),
    ).toEqual([]);
  });

  it("refuses what is not an Expo push token, and callers without a session", async () => {
    const client = api.clientFor(await api.signInAsGuest());
    expect((await client["push-tokens"].$put({ json: { token: "abc" } })).status).toBe(400);
    expect(
      (await api.client["push-tokens"].$put({ json: { token: "ExponentPushToken[x]" } })).status,
    ).toBe(401);
  });

  it("deletes the User's devices with the account", async () => {
    const { client, userId } = await proGuestWithDevice();

    expect((await client.me.$delete()).status).toBe(200);

    const rows = await api.db
      .select()
      .from(schema.pushTokens)
      .where(eq(schema.pushTokens.userId, userId));
    expect(rows).toEqual([]);
  });
});
