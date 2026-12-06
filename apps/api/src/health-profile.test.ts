import { schema } from "@foodie/db";
import { HEALTH_CONSENT_VERSION, type HealthProfileInput } from "@foodie/shared";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

const emptyProfile: HealthProfileInput = {
  sex: null,
  age: null,
  heightCm: null,
  weightKg: null,
  activityLevel: null,
  goal: null,
  pace: null,
  bodyFatPercent: null,
  dietType: null,
  allergies: [],
  redFlags: [],
  dislikedProductIds: [],
};
/** The fields of an empty Health Profile as the API returns them. */
const { dislikedProductIds: _, ...emptyFields } = emptyProfile;

describe.skipIf(!testDatabaseUrl)("Health Profile (real Postgres)", () => {
  let broccoliId: string;
  let celeryId: string;

  beforeAll(async () => {
    const rows = await api.db
      .insert(schema.products)
      .values(
        ["Health test broccoli", "Health test celery"].map((name) => ({
          name,
          source: "test",
          caloriesPer100g: 30,
          proteinPer100g: 2,
          fatPer100g: 0.3,
          carbsPer100g: 5,
        })),
      )
      .returning({ id: schema.products.id });
    [broccoliId, celeryId] = rows.map((r) => r.id) as [string, string];
    await api.db
      .insert(schema.productNames)
      .values({ productId: celeryId, language: "de", name: "Gesundheitstest Sellerie" });
  });

  /** A new Guest with a typed client for the Health Profile routes. */
  async function newUser() {
    const client = api.clientFor(await api.signInAsGuest());
    const hp = client["health-profile"];
    return {
      client,
      get: async () => {
        const res = await hp.$get();
        expect(res.status).toBe(200);
        return (await res.json()).healthProfile;
      },
      // The cast lets a test send a consent version the API does not know.
      consent: (version: string = HEALTH_CONSENT_VERSION) =>
        hp.consent.$put({ json: { version: version as typeof HEALTH_CONSENT_VERSION } }),
      withdraw: () => hp.consent.$delete(),
      update: (json: HealthProfileInput) => hp.$put({ json }),
      /** Stores the consent as given to an older consent text, as after a new text ships. */
      outdateConsent: async () => {
        const me = await client.me.$get();
        if (me.status !== 200) throw new Error(`me failed: ${me.status}`);
        await api.db
          .update(schema.healthProfiles)
          .set({ consentVersion: "2025-01-01" })
          .where(eq(schema.healthProfiles.userId, (await me.json()).user.id));
      },
    };
  }

  const filled: () => HealthProfileInput = () => ({
    sex: "female",
    age: 34,
    heightCm: 168,
    weightKg: 64.5,
    activityLevel: "moderate",
    goal: "lose_weight",
    pace: "slow",
    bodyFatPercent: 27,
    dietType: "pescatarian",
    allergies: ["peanuts", "lactose"],
    redFlags: [],
    dislikedProductIds: [broccoliId, celeryId],
  });

  it("has no Health Profile before consent", async () => {
    const user = await newUser();
    expect(await user.get()).toBeNull();
  });

  it("refuses to store anything before consent", async () => {
    const user = await newUser();

    const res = await user.update(filled());

    expect(res.status).toBe(403);
    expect(await user.get()).toBeNull();
  });

  it("records consent with its version and time, and starts an empty Health Profile", async () => {
    const user = await newUser();
    const before = Date.now();

    const res = await user.consent();

    expect(res.status).toBe(200);
    const profile = await user.get();
    expect(profile?.consent.version).toBe(HEALTH_CONSENT_VERSION);
    expect(new Date(profile?.consent.givenAt ?? 0).getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(profile).toMatchObject(emptyFields);
    expect(profile?.dislikedProducts).toEqual([]);
  });

  it("rejects consent to a consent text it does not know", async () => {
    const user = await newUser();

    const res = await user.consent("1999-01-01");

    expect(res.status).toBe(400);
    expect(await user.get()).toBeNull();
  });

  it("stores the Health Profile after consent, with disliked Products by name", async () => {
    const user = await newUser();
    await user.consent();

    const res = await user.update(filled());

    expect(res.status).toBe(200);
    const profile = await user.get();
    expect(profile).toMatchObject({
      sex: "female",
      age: 34,
      heightCm: 168,
      weightKg: 64.5,
      activityLevel: "moderate",
      goal: "lose_weight",
      pace: "slow",
      bodyFatPercent: 27,
      dietType: "pescatarian",
      redFlags: [],
    });
    expect(profile?.allergies.sort()).toEqual(["lactose", "peanuts"]);
    expect(profile?.dislikedProducts.map((p) => p.name).sort()).toEqual([
      "Health test broccoli",
      "Health test celery",
    ]);
  });

  it("names disliked Products in the User's language, falling back to English", async () => {
    const user = await newUser();
    await user.client.me.language.$put({
      json: { language: "de", changedAt: new Date().toISOString() },
    });
    await user.consent();
    await user.update(filled());

    const names = (await user.get())?.dislikedProducts.map((p) => p.name).sort();

    expect(names).toEqual(["Gesundheitstest Sellerie", "Health test broccoli"]);
  });

  it("an update replaces the previous values, including disliked Products", async () => {
    const user = await newUser();
    await user.consent();
    await user.update(filled());

    await user.update({ ...emptyProfile, weightKg: 62, dislikedProductIds: [celeryId] });

    const profile = await user.get();
    expect(profile).toMatchObject({ ...emptyFields, weightKg: 62 });
    expect(profile?.dislikedProducts).toEqual([{ id: celeryId, name: "Health test celery" }]);
  });

  it("giving consent again keeps the stored Health Profile", async () => {
    const user = await newUser();
    await user.consent();
    await user.update(filled());

    await user.consent();

    expect((await user.get())?.weightKg).toBe(64.5);
  });

  it("refuses health fields under an outdated consent version, keeping what was stored", async () => {
    const user = await newUser();
    await user.consent();
    await user.update(filled());
    await user.outdateConsent();

    const res = await user.update({ ...filled(), weightKg: 70 });

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "consent_outdated" });
    expect((await user.get())?.weightKg).toBe(64.5);
  });

  it("saves health fields again after consenting to the current version", async () => {
    const user = await newUser();
    await user.consent();
    await user.outdateConsent();

    await user.consent();
    const res = await user.update({ ...filled(), weightKg: 70 });

    expect(res.status).toBe(200);
    expect((await user.get())?.weightKg).toBe(70);
  });

  it("rejects values out of range and unknown Products", async () => {
    const user = await newUser();
    await user.consent();

    expect((await user.update({ ...filled(), heightCm: 20 })).status).toBe(400);
    expect((await user.update({ ...filled(), age: 7 })).status).toBe(400);
    const unknownProduct = await user.update({
      ...filled(),
      dislikedProductIds: ["00000000-0000-4000-8000-000000000000"],
    });
    expect(unknownProduct.status).toBe(400);
    expect((await user.get())?.weightKg).toBeNull();
  });

  it("withdrawing consent deletes the stored health data", async () => {
    const user = await newUser();
    await user.consent();
    await user.update(filled());

    const res = await user.withdraw();

    expect(res.status).toBe(200);
    expect(await user.get()).toBeNull();
    expect((await user.update(filled())).status).toBe(403);
    // Consenting again starts from an empty Health Profile.
    await user.consent();
    expect(await user.get()).toMatchObject({ weightKg: null, dislikedProducts: [] });
  });

  it("withdrawing consent deletes the User's Nutritionist Conversations and Proposals", async () => {
    /** A Conversation with one message and a Proposal in it, stored directly. */
    async function conversationOf(user: Awaited<ReturnType<typeof newUser>>) {
      const me = await user.client.me.$get();
      if (me.status !== 200) throw new Error(`me failed: ${me.status}`);
      const userId = (await me.json()).user.id;
      const conversationId = crypto.randomUUID();
      await api.db
        .insert(schema.conversations)
        .values({ id: conversationId, userId, title: "Diet" });
      const [message] = await api.db
        .insert(schema.conversationMessages)
        .values({ conversationId, role: "assistant", text: "Try this soup." })
        .returning({ id: schema.conversationMessages.id });
      if (!message) throw new Error("inserting a message failed");
      const proposalId = crypto.randomUUID();
      await api.db.insert(schema.proposals).values({
        id: proposalId,
        conversationId,
        messageId: message.id,
        kind: "create_recipe",
        content: {} as never,
      });
      return { conversationId, proposalId };
    }
    const stored = async (ids: { conversationId: string; proposalId: string }) => ({
      conversations: await api.db
        .select()
        .from(schema.conversations)
        .where(eq(schema.conversations.id, ids.conversationId)),
      proposals: await api.db
        .select()
        .from(schema.proposals)
        .where(eq(schema.proposals.id, ids.proposalId)),
    });
    const user = await newUser();
    const other = await newUser();
    await user.consent();
    const mine = await conversationOf(user);
    const theirs = await conversationOf(other);

    expect((await user.withdraw()).status).toBe(200);

    expect(await stored(mine)).toEqual({ conversations: [], proposals: [] });
    const kept = await stored(theirs);
    expect(kept.conversations).toHaveLength(1);
    expect(kept.proposals).toHaveLength(1);
  });

  it("belongs to the User: another User sees and changes only their own", async () => {
    const alice = await newUser();
    const bob = await newUser();
    await alice.consent();
    await alice.update(filled());

    expect(await bob.get()).toBeNull();
    await bob.consent();
    await bob.update({ ...emptyProfile, weightKg: 90 });
    await bob.withdraw();

    expect((await alice.get())?.weightKg).toBe(64.5);
  });

  it("returns Daily Targets computed from the Health Profile", async () => {
    const user = await newUser();
    await user.consent();
    expect((await user.get())?.dailyTargets).toEqual({
      status: "incomplete",
      missing: ["sex", "age", "heightCm", "weightKg", "activityLevel", "goal"],
    });

    // Katch–McArdle: 370 + 21.6 × 64.5 × 0.73 = 1387.04; × 1.55 = 2149.9; − 0.25 × 1100
    await user.update(filled());
    expect((await user.get())?.dailyTargets).toMatchObject({
      status: "ok",
      formula: "katch_mcardle",
      targets: { calories: 1875 },
      weeklyChangeKg: -0.25,
      limitsApplied: [],
    });

    await user.update({ ...filled(), redFlags: ["pregnancy"] });
    expect((await user.get())?.dailyTargets).toEqual({
      status: "red_flags",
      redFlags: ["pregnancy"],
    });
  });

  it("requires a session", async () => {
    const res = await api.client["health-profile"].$get();
    expect(res.status).toBe(401);
  });
});
