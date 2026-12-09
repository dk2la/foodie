import {
  importProductNames,
  importProducts,
  readProductNames,
  readProductSeed,
  schema,
} from "@foodie/db";
import {
  type AiImportAnswer,
  IMPORT_JOB_ATTEMPTS,
  IMPORT_RETRY_WINDOW_SECONDS,
  IMPORT_RUN_TIMEOUT_SECONDS,
  importDraftToRecipeInput,
} from "@foodie/shared";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_MODELS, DEFAULT_QUOTAS } from "../ai.js";
import { createTestApi, testDatabaseUrl } from "../test/harness.js";
import { COST_PER_CALL } from "../test/mock-ai.js";
import { TRIAL_IMPORTS } from "./trial-imports.js";
import { MAX_VIDEO_AUDIO_SECONDS } from "./video.js";

const api = createTestApi();
type Client = ReturnType<typeof api.clientFor>;

const PASTED =
  "Сырники: 400 г творога, 1 яйцо, 2 ст. л. сахара, щепотка соли. Смешать и жарить по 3 минуты с каждой стороны.";

const SYRNIKI: AiImportAnswer = {
  recipe: {
    title: "Сырники",
    description: "Быстрые сырники к завтраку.",
    author: null,
    servings: 2,
    prepMinutes: 10,
    cookMinutes: 6,
    totalMinutes: null,
    cuisine: "русская",
    ingredientGroups: [
      {
        name: null,
        ingredients: [
          { line: "400 г творога", name: "творог", amount: 400, unit: "g", note: null },
          { line: "1 яйцо", name: "яйцо", amount: 1, unit: "pcs", note: null },
          { line: "2 ст. л. сахара", name: "сахар", amount: 2, unit: "tbsp", note: null },
          { line: "щепотка соли", name: "xqzvwk", amount: null, unit: null, note: "щепотка" },
        ],
      },
    ],
    steps: [
      { text: "Смешать всё.", timerSeconds: null, ingredientNumbers: [1, 2, 3, 4, 4, 9] },
      { text: "Жарить по 3 минуты с каждой стороны.", timerSeconds: 180, ingredientNumbers: [] },
    ],
  },
};

describe.skipIf(!testDatabaseUrl)("AI Import from pasted text (real Postgres, mock model)", () => {
  beforeAll(async () => {
    await importProducts(api.db, await readProductSeed());
    await importProductNames(api.db, await readProductNames());
  }, 120_000);

  beforeEach(() => {
    api.ai.reset();
    // Jobs a test left queued never run in another test.
    api.importQueue.pending.length = 0;
    api.ai.answerWith(() => SYRNIKI);
  });

  async function guest({ pro }: { pro: boolean }) {
    const token = await api.signInAsGuest();
    const userId = (await (await api.clientFor(token).me.$get()).json()).user.id;
    if (pro) {
      const res = await api.sendRevenueCatEvent({
        id: `evt-ai-import-${userId}`,
        type: "INITIAL_PURCHASE",
        app_user_id: userId,
        entitlement_ids: ["pro"],
        event_timestamp_ms: Date.now(),
        expiration_at_ms: Date.now() + 30 * 24 * 60 * 60 * 1000,
      });
      expect(res.status).toBe(200);
    }
    return { client: api.clientFor(token), userId };
  }

  function start(client: Client, text = PASTED, language = "ru", sourceUrl?: string) {
    return client.imports.ai.text.$post(
      { json: { text, ...(sourceUrl ? { sourceUrl } : {}) } },
      { headers: { "Accept-Language": language } },
    );
  }

  async function started(client: Client, text = PASTED) {
    const res = await start(client, text);
    expect(res.status).toBe(202);
    if (res.status !== 202) throw new Error("unreachable");
    return res.json();
  }

  function secondsAgo(seconds: number) {
    return new Date(Date.now() - seconds * 1000);
  }

  /** Moves a job back in time, or marks runs as started, as SQS deliveries would have. */
  function setJob(
    id: string,
    values: Partial<
      Pick<typeof schema.importJobs.$inferInsert, "createdAt" | "startedAt" | "attempts">
    >,
  ) {
    return api.db.update(schema.importJobs).set(values).where(eq(schema.importJobs.id, id));
  }

  async function job(client: Client, id: string) {
    const res = await client.imports.ai.jobs[":id"].$get({ param: { id } });
    if (res.status !== 200) throw new Error(`Reading the job failed: ${res.status}`);
    return res.json();
  }

  it("stores a processing job, then a ready one with an Import Draft in the UI language", async () => {
    const { client, userId } = await guest({ pro: true });

    const created = await started(client);
    expect(created).toMatchObject({ status: "processing", draftId: null, error: null });
    expect(await job(client, created.id)).toEqual(created);
    expect(api.ai.calls).toEqual([]);

    await api.importQueue.runAll();

    const ready = await job(client, created.id);
    expect(ready).toMatchObject({ status: "ready", error: null, draftId: expect.any(String) });
    const [call] = api.ai.calls;
    expect(call?.prompt).toBe(PASTED);
    expect(call?.system).toMatch(/Russian/);
    expect(call?.system).toMatch(/metric/);

    const res = await client.imports.drafts[":id"].$get({ param: { id: ready.draftId ?? "" } });
    expect(res.status).toBe(200);
    if (res.status !== 200) throw new Error("unreachable");
    const draft = await res.json();
    expect(draft).toMatchObject({
      source: { url: null, author: null },
      title: "Сырники",
      servings: 2,
      cuisine: "русская",
      steps: [
        { text: "Смешать всё.", timerSeconds: null, ingredientKeys: ["i1", "i2", "i3", "i4"] },
        { text: "Жарить по 3 минуты с каждой стороны.", timerSeconds: 180, ingredientKeys: [] },
      ],
    });
    const [cottageCheese, egg, sugar, unknown] = draft.ingredientGroups[0]?.ingredients ?? [];
    expect(cottageCheese).toMatchObject({
      key: "i1",
      line: "400 г творога",
      quantity: { amount: 400, unit: "g" },
    });
    expect(egg).toMatchObject({ name: "яйцо", quantity: { amount: 1, unit: "pcs" } });
    expect(egg?.productId).not.toBeNull();
    expect(sugar?.quantity).toEqual({ amount: 2, unit: "tbsp" });
    expect(unknown).toMatchObject({ productId: null, quantity: null, note: "щепотка" });

    // The pasted text is not kept once the job is done.
    const [row] = await api.db
      .select()
      .from(schema.importJobs)
      .where(eq(schema.importJobs.id, created.id));
    expect(row?.input).toBeNull();

    // The model call went through the AI gateway's cost log.
    const log = await api.db
      .select()
      .from(schema.aiRequests)
      .where(eq(schema.aiRequests.userId, userId));
    expect(log).toMatchObject([{ task: "ai-import", costUsd: COST_PER_CALL }]);

    // Confirming works as for Site Import; the Recipe has no Source link.
    const confirm = await client.imports.drafts[":id"].confirm.$post({
      param: { id: draft.id },
      json: importDraftToRecipeInput(draft),
    });
    expect(confirm.status).toBe(201);
    if (confirm.status !== 201) throw new Error("unreachable");
    expect((await confirm.json()).source).toBeNull();
    expect((await job(client, created.id)).draftId).toBeNull();
  });

  it("keeps the link pasted text was copied from as the draft's Source", async () => {
    const { client } = await guest({ pro: true });
    const res = await start(client, PASTED, "ru", "https://www.tiktok.com/@chef/video/1");
    expect(res.status).toBe(202);
    if (res.status !== 202) throw new Error("unreachable");
    const created = await res.json();
    expect(created).toMatchObject({
      kind: "text",
      sourceUrl: "https://www.tiktok.com/@chef/video/1",
    });

    await api.importQueue.runAll();

    const ready = await job(client, created.id);
    const draft = await client.imports.drafts[":id"].$get({ param: { id: ready.draftId ?? "" } });
    if (draft.status !== 200) throw new Error(`Reading the draft failed: ${draft.status}`);
    expect((await draft.json()).source).toEqual({
      url: "https://www.tiktok.com/@chef/video/1",
      author: null,
    });
    expect((await start(client, PASTED, "ru", "javascript:alert(1)")).status).toBe(400);
  });

  it("fails the job with no_recipe when the text has no Recipe", async () => {
    const { client } = await guest({ pro: true });
    api.ai.answerWith(() => ({ recipe: null }));

    const created = await started(client, "Hello, how are you?");
    await api.importQueue.runAll();

    expect(await job(client, created.id)).toMatchObject({
      status: "failed",
      error: "no_recipe",
      draftId: null,
    });
  });

  it("fails the job when the model fails or answers outside the schema", async () => {
    const { client } = await guest({ pro: true });
    api.ai.answerWith(() => ({ recipe: { ...SYRNIKI.recipe, servings: "two" } }));
    const invalid = await started(client);
    await api.importQueue.runAll();
    expect(await job(client, invalid.id)).toMatchObject({ status: "failed", error: "failed" });

    api.ai.fail();
    const down = await started(client);
    await api.importQueue.runAll();
    expect(await job(client, down.id)).toMatchObject({ status: "failed", error: "failed" });
    expect((await (await client.recipes.$get()).json()).recipes).toEqual([]);
  });

  describe("Trial Imports", () => {
    async function trialsLeft(client: Client) {
      return (await (await client.me.$get()).json()).user.trialImportsLeft;
    }

    function setTrialsUsed(userId: string, used: number) {
      return api.db
        .update(schema.users)
        .set({ trialImportsUsed: used })
        .where(eq(schema.users.id, userId));
    }

    function jobsOf(userId: string) {
      return api.db.select().from(schema.importJobs).where(eq(schema.importJobs.userId, userId));
    }

    it("lets a free User make 5 AI Imports, then answers 403 pro_required and stores no job", async () => {
      const { client, userId } = await guest({ pro: false });
      expect(await trialsLeft(client)).toBe(TRIAL_IMPORTS);

      for (let i = 1; i <= TRIAL_IMPORTS; i++) {
        const created = await started(client);
        await api.importQueue.runAll();
        expect(await job(client, created.id)).toMatchObject({ status: "ready" });
        expect(await trialsLeft(client)).toBe(TRIAL_IMPORTS - i);
      }

      const res = await start(client);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "pro_required", feature: "ai-import" });
      expect(await jobsOf(userId)).toHaveLength(TRIAL_IMPORTS);
      expect(await trialsLeft(client)).toBe(0);
    });

    it("gives the Trial Import back when the import fails", async () => {
      const { client } = await guest({ pro: false });

      api.ai.fail();
      const down = await started(client);
      expect(await trialsLeft(client)).toBe(TRIAL_IMPORTS - 1);
      await api.importQueue.runAll();
      expect(await job(client, down.id)).toMatchObject({ status: "failed" });
      expect(await trialsLeft(client)).toBe(TRIAL_IMPORTS);

      api.ai.reset();
      api.ai.answerWith(() => ({ recipe: null }));
      const empty = await started(client, "Hello, how are you?");
      await api.importQueue.runAll();
      expect(await job(client, empty.id)).toMatchObject({ error: "no_recipe" });
      expect(await trialsLeft(client)).toBe(TRIAL_IMPORTS);

      // A refused start takes nothing either.
      expect((await start(client, "   ")).status).toBe(400);
      expect(await trialsLeft(client)).toBe(TRIAL_IMPORTS);
    });

    it("gives the Trial Import back once a job older than the retry window shows as failed", async () => {
      const { client, userId } = await guest({ pro: false });
      const created = await started(client);
      await setJob(created.id, { createdAt: secondsAgo(IMPORT_RETRY_WINDOW_SECONDS + 1) });

      expect(await job(client, created.id)).toMatchObject({ status: "failed", error: "failed" });
      expect(await job(client, created.id)).toMatchObject({ status: "failed" });
      expect(await trialsLeft(client)).toBe(TRIAL_IMPORTS);
      // The queued run finds the job failed: it is neither claimed nor run.
      await api.importQueue.runAll();
      expect(await jobsOf(userId)).toMatchObject([
        { status: "failed", draftId: null, attempts: 0, startedAt: null },
      ]);
      expect(api.ai.calls).toEqual([]);
    });

    it("gives the Trial Import back once every attempt is used and the last ran out of time", async () => {
      const { client } = await guest({ pro: false });
      const created = await started(client);

      // The last attempt may still be running.
      await setJob(created.id, {
        attempts: IMPORT_JOB_ATTEMPTS,
        startedAt: secondsAgo(IMPORT_RUN_TIMEOUT_SECONDS - 30),
      });
      expect(await job(client, created.id)).toMatchObject({ status: "processing" });
      expect(await trialsLeft(client)).toBe(TRIAL_IMPORTS - 1);

      await setJob(created.id, { startedAt: secondsAgo(IMPORT_RUN_TIMEOUT_SECONDS + 1) });
      const list = (await (await client.imports.ai.jobs.$get()).json()).jobs;
      expect(list).toMatchObject([{ id: created.id, status: "failed", error: "failed" }]);
      expect(await job(client, created.id)).toMatchObject({ status: "failed" });
      expect(await trialsLeft(client)).toBe(TRIAL_IMPORTS);
    });

    it("keeps a job with attempts left processing after a run ran out of time", async () => {
      const { client } = await guest({ pro: false });
      const created = await started(client);
      await setJob(created.id, {
        attempts: IMPORT_JOB_ATTEMPTS - 1,
        startedAt: secondsAgo(IMPORT_RUN_TIMEOUT_SECONDS + 60),
        createdAt: secondsAgo(2 * IMPORT_RUN_TIMEOUT_SECONDS),
      });

      expect(await job(client, created.id)).toMatchObject({ status: "processing" });
      expect(await trialsLeft(client)).toBe(TRIAL_IMPORTS - 1);
      // SQS delivers it again, and that run succeeds.
      await api.importQueue.runAll();
      expect(await job(client, created.id)).toMatchObject({ status: "ready" });
      expect(await trialsLeft(client)).toBe(TRIAL_IMPORTS - 1);
    });

    it("never takes more than the Trial Imports left when starts race", async () => {
      const { client, userId } = await guest({ pro: false });
      await setTrialsUsed(userId, TRIAL_IMPORTS - 1);

      const statuses = (await Promise.all([start(client), start(client), start(client)])).map(
        (res) => res.status,
      );

      expect(statuses.filter((s) => s === 202)).toHaveLength(1);
      expect(statuses.filter((s) => s === 403)).toHaveLength(2);
      expect(await jobsOf(userId)).toHaveLength(1);
      expect(await trialsLeft(client)).toBe(0);
    });

    it("lets Pro import without Trial Imports and takes none", async () => {
      const { client, userId } = await guest({ pro: true });
      await setTrialsUsed(userId, TRIAL_IMPORTS);
      expect((await started(client)).status).toBe("processing");
      expect(await trialsLeft(client)).toBe(0);

      const { client: fresh } = await guest({ pro: true });
      await started(fresh);
      expect(await trialsLeft(fresh)).toBe(TRIAL_IMPORTS);
      expect(await jobsOf(userId)).toMatchObject([{ trial: false }]);
    });
  });

  it("shows a job only to its Household", async () => {
    const { client } = await guest({ pro: true });
    const { client: stranger } = await guest({ pro: true });
    const created = await started(client);

    const res = await stranger.imports.ai.jobs[":id"].$get({ param: { id: created.id } });
    expect(res.status).toBe(404);
    expect((await stranger.imports.ai.jobs[":id"].$get({ param: { id: "nope" } })).status).toBe(
      404,
    );
  });

  it("answers 400 for empty text", async () => {
    const { client } = await guest({ pro: true });
    expect((await start(client, "   ")).status).toBe(400);
  });

  it("answers 429 at the Quota before storing a job, and fails a queued job that reaches it", async () => {
    const { client, userId } = await guest({ pro: true });
    const [quota] = DEFAULT_QUOTAS["ai-import"];
    if (!quota) throw new Error("ai-import has no Quota");
    // One request short of the Quota: a job can still start.
    const used = (n: number) =>
      api.db.insert(schema.aiRequests).values(
        Array.from({ length: n }, () => ({
          userId,
          task: "ai-import",
          model: "test/model",
          inputTokens: 1,
          outputTokens: 1,
          costUsd: 0,
        })),
      );
    await used(quota.limit - 1);
    const queued = await started(client);
    await used(1);

    const res = await start(client);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: "quota_exceeded",
      retryAfterSeconds: expect.any(Number),
    });

    await api.importQueue.runAll();
    expect(await job(client, queued.id)).toMatchObject({
      status: "failed",
      error: "quota_exceeded",
    });
    expect(api.ai.calls).toEqual([]);
  });

  it("answers 503 ai_unavailable once the month's AI Budget is spent", async () => {
    const { client } = await guest({ pro: true });
    // A month of its own, so other tests keep their budget.
    api.ai.setNow(new Date("2033-03-15T12:00:00Z"));
    await api.db.insert(schema.aiSpendDays).values({
      day: "2033-03-01",
      task: "ai-import",
      requests: 1,
      costUsd: api.ai.config.monthlyBudgetUsd,
    });

    const res = await start(client);

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "ai_unavailable" });
    expect(api.ai.calls).toEqual([]);
  });

  describe("from a video link", () => {
    const VIDEO_URL = "https://youtu.be/syrniki01";
    const VIDEO = {
      url: "https://www.youtube.com/watch?v=syrniki01",
      title: "Syrniki in 10 minutes",
      description: "Cottage cheese 400 g, 1 egg, 2 tbsp sugar, a pinch of salt.",
      author: "Babushka's Kitchen",
      subtitles: "mix everything then fry three minutes on each side",
      durationSeconds: 95,
    };

    function startVideo(client: Client, url = VIDEO_URL) {
      return client.imports.ai.video.$post(
        { json: { url } },
        { headers: { "Accept-Language": "ru" } },
      );
    }

    async function startedVideo(client: Client, url = VIDEO_URL) {
      const res = await startVideo(client, url);
      expect(res.status).toBe(202);
      if (res.status !== 202) throw new Error("unreachable");
      return res.json();
    }

    beforeEach(() => {
      api.videos.clear();
      api.videos.set(VIDEO_URL, VIDEO);
    });

    it("reads the description and subtitles into an Import Draft with the video as Source", async () => {
      const { client } = await guest({ pro: true });

      const created = await startedVideo(client);
      expect(created).toMatchObject({
        kind: "video",
        sourceUrl: VIDEO_URL,
        status: "processing",
        draftId: null,
      });
      expect(api.ai.calls).toEqual([]);

      await api.importQueue.runAll();

      const ready = await job(client, created.id);
      expect(ready).toMatchObject({ status: "ready", error: null, draftId: expect.any(String) });
      const [call] = api.ai.calls;
      expect(call?.prompt).toContain("Title: Syrniki in 10 minutes");
      expect(call?.prompt).toContain(VIDEO.description);
      expect(call?.prompt).toContain(`Subtitles:\n${VIDEO.subtitles}`);
      expect(call?.system).toMatch(/video/);
      expect(call?.system).toMatch(/Russian/);

      const res = await client.imports.drafts[":id"].$get({ param: { id: ready.draftId ?? "" } });
      if (res.status !== 200) throw new Error(`Reading the draft failed: ${res.status}`);
      const draft = await res.json();
      // The channel wins over an author the model read; only text is kept, no thumbnail.
      expect(draft.source).toEqual({ url: VIDEO.url, author: "Babushka's Kitchen" });
      expect(draft.title).toBe("Сырники");

      const confirm = await client.imports.drafts[":id"].confirm.$post({
        param: { id: draft.id },
        json: importDraftToRecipeInput(draft),
      });
      expect(confirm.status).toBe(201);
      if (confirm.status !== 201) throw new Error("unreachable");
      expect((await confirm.json()).source).toEqual({
        url: VIDEO.url,
        author: "Babushka's Kitchen",
      });
    });

    it("fails with video_unavailable when the video cannot be read, without a model call", async () => {
      const { client } = await guest({ pro: true });

      const created = await startedVideo(client, "https://www.tiktok.com/@someone/video/1");
      await api.importQueue.runAll();

      expect(await job(client, created.id)).toMatchObject({
        status: "failed",
        error: "video_unavailable",
      });
      expect(api.ai.calls).toEqual([]);
    });

    describe("without description or subtitles", () => {
      const SILENT = { ...VIDEO, description: " ", subtitles: null };
      const AUDIO = {
        data: new Uint8Array([0xff, 0xf3, 0x44, 0xc4]),
        mediaType: "audio/mpeg" as const,
      };

      beforeEach(() => {
        api.audios.clear();
        api.videos.set(VIDEO_URL, SILENT);
        api.audios.set(VIDEO.url, AUDIO);
      });

      it("sends the audio to the audio model and logs it under its own task", async () => {
        const { client, userId } = await guest({ pro: true });

        const created = await startedVideo(client);
        await api.importQueue.runAll();

        const ready = await job(client, created.id);
        expect(ready).toMatchObject({ status: "ready", error: null, draftId: expect.any(String) });
        expect(api.ai.calls).toHaveLength(1);
        const [call] = api.ai.calls;
        expect(call?.modelId).toBe(DEFAULT_MODELS["ai-import-audio"]);
        expect(call?.files).toEqual(["audio/mpeg"]);
        expect(call?.prompt).toContain("Title: Syrniki in 10 minutes");
        expect(call?.prompt).toContain("audio");
        expect(call?.system).toMatch(/audio/);
        expect(call?.system).toMatch(/Russian/);

        const log = await api.db
          .select()
          .from(schema.aiRequests)
          .where(eq(schema.aiRequests.userId, userId));
        expect(log).toMatchObject([{ task: "ai-import-audio", costUsd: COST_PER_CALL }]);

        const res = await client.imports.drafts[":id"].$get({ param: { id: ready.draftId ?? "" } });
        if (res.status !== 200) throw new Error(`Reading the draft failed: ${res.status}`);
        expect((await res.json()).source).toEqual({ url: VIDEO.url, author: "Babushka's Kitchen" });
      });

      it("reads a video with a description from its text, without its audio", async () => {
        const { client } = await guest({ pro: true });
        api.videos.set(VIDEO_URL, { ...VIDEO, subtitles: null });

        const created = await startedVideo(client);
        await api.importQueue.runAll();

        expect(await job(client, created.id)).toMatchObject({ status: "ready" });
        expect(api.ai.calls.map((c) => c.files)).toEqual([[]]);
      });

      it("fails with video_too_long over the length limit, downloading nothing", async () => {
        const { client } = await guest({ pro: false });
        api.videos.set(VIDEO_URL, { ...SILENT, durationSeconds: MAX_VIDEO_AUDIO_SECONDS + 1 });
        api.audios.clear();

        const created = await startedVideo(client);
        await api.importQueue.runAll();

        expect(await job(client, created.id)).toMatchObject({
          status: "failed",
          error: "video_too_long",
        });
        expect(api.ai.calls).toEqual([]);
        // A failed import gives its Trial Import back.
        expect((await (await client.me.$get()).json()).user.trialImportsLeft).toBe(TRIAL_IMPORTS);
      });

      it("fails with video_too_long when the audio download is over the size limit", async () => {
        const { client } = await guest({ pro: true });
        api.videos.set(VIDEO_URL, { ...SILENT, durationSeconds: null });
        api.audios.set(VIDEO.url, "too_long");

        const created = await startedVideo(client);
        await api.importQueue.runAll();

        expect(await job(client, created.id)).toMatchObject({ error: "video_too_long" });
        expect(api.ai.calls).toEqual([]);
      });

      it("fails with video_unavailable when the audio cannot be downloaded", async () => {
        const { client } = await guest({ pro: true });
        api.audios.clear();

        const created = await startedVideo(client);
        await api.importQueue.runAll();

        expect(await job(client, created.id)).toMatchObject({ error: "video_unavailable" });
        expect(api.ai.calls).toEqual([]);
      });

      it("fails with quota_exceeded at the audio Quota, before downloading", async () => {
        const { client, userId } = await guest({ pro: true });
        const [quota] = DEFAULT_QUOTAS["ai-import-audio"];
        if (!quota) throw new Error("ai-import-audio has no Quota");
        await api.db.insert(schema.aiRequests).values(
          Array.from({ length: quota.limit }, () => ({
            userId,
            task: "ai-import-audio",
            model: "test/model",
            inputTokens: 1,
            outputTokens: 1,
            costUsd: 0,
          })),
        );
        // Downloading would fail the job differently.
        api.audios.clear();

        const created = await startedVideo(client);
        await api.importQueue.runAll();

        expect(await job(client, created.id)).toMatchObject({ error: "quota_exceeded" });
        expect(api.ai.calls).toEqual([]);
      });

      it("fails with no_recipe when the model hears no recipe", async () => {
        const { client } = await guest({ pro: true });
        api.ai.answerWith(() => ({ recipe: null }));

        const created = await startedVideo(client);
        await api.importQueue.runAll();

        expect(await job(client, created.id)).toMatchObject({
          status: "failed",
          error: "no_recipe",
        });
        expect(api.ai.calls).toHaveLength(1);
      });
    });

    it("answers 400 for a link that is not a video", async () => {
      const { client } = await guest({ pro: true });
      expect((await startVideo(client, "https://www.allrecipes.com/recipe/1/")).status).toBe(400);
      expect((await startVideo(client, "youtube.com/watch?v=1")).status).toBe(400);
    });

    it("takes a Trial Import without Pro and gives it back when the video cannot be read", async () => {
      const { client, userId } = await guest({ pro: false });
      const trialsLeft = async () => (await (await client.me.$get()).json()).user.trialImportsLeft;

      const created = await startedVideo(client, "https://www.instagram.com/reel/gone/");
      expect(await trialsLeft()).toBe(TRIAL_IMPORTS - 1);
      await api.importQueue.runAll();

      expect(await job(client, created.id)).toMatchObject({ error: "video_unavailable" });
      expect(await trialsLeft()).toBe(TRIAL_IMPORTS);

      await api.db
        .update(schema.users)
        .set({ trialImportsUsed: TRIAL_IMPORTS })
        .where(eq(schema.users.id, userId));
      expect((await startVideo(client)).status).toBe(403);
    });
  });

  it("lists the Household's pending, ready and failed imports, and dismisses one", async () => {
    const { client } = await guest({ pro: true });
    const { client: stranger } = await guest({ pro: true });
    api.videos.set("https://www.instagram.com/reel/abc/", {
      url: "https://www.instagram.com/reel/abc/",
      title: null,
      description: null,
      author: null,
      subtitles: null,
      durationSeconds: 30,
    });

    const failed = await started(client);
    api.ai.fail();
    await api.importQueue.runAll();
    api.ai.reset();
    api.ai.answerWith(() => SYRNIKI);
    const ready = await started(client);
    const confirmed = await started(client);
    await api.importQueue.runAll();
    const confirmedDraft = (await job(client, confirmed.id)).draftId ?? "";
    const draftRes = await client.imports.drafts[":id"].$get({ param: { id: confirmedDraft } });
    if (draftRes.status !== 200) throw new Error("unreachable");
    await client.imports.drafts[":id"].confirm.$post({
      param: { id: confirmedDraft },
      json: importDraftToRecipeInput(await draftRes.json()),
    });
    const pending = await (
      await client.imports.ai.video.$post({ json: { url: "https://www.instagram.com/reel/abc/" } })
    ).json();

    const list = async (c: Client) => (await (await c.imports.ai.jobs.$get()).json()).jobs;
    const jobs = await list(client);
    // Newest first; the confirmed one is gone, its Recipe exists.
    expect(jobs.map((j) => [j.id, j.status])).toEqual([
      ["id" in pending ? pending.id : "", "processing"],
      [ready.id, "ready"],
      [failed.id, "failed"],
    ]);
    expect(jobs[0]).toMatchObject({
      kind: "video",
      sourceUrl: "https://www.instagram.com/reel/abc/",
    });
    expect(await list(stranger)).toEqual([]);

    expect(
      (await stranger.imports.ai.jobs[":id"].$delete({ param: { id: failed.id } })).status,
    ).toBe(404);
    expect((await client.imports.ai.jobs[":id"].$delete({ param: { id: failed.id } })).status).toBe(
      204,
    );
    expect((await list(client)).map((j) => j.id)).not.toContain(failed.id);
  });

  it("fails a job whose run comes after the retry window instead of running it", async () => {
    const { client } = await guest({ pro: true });
    const created = await started(client);
    await setJob(created.id, { createdAt: secondsAgo(IMPORT_RETRY_WINDOW_SECONDS + 1) });

    await api.importQueue.runAll();

    const [row] = await api.db
      .select()
      .from(schema.importJobs)
      .where(eq(schema.importJobs.id, created.id));
    expect(row).toMatchObject({ status: "failed", error: "failed", input: null, attempts: 0 });
    expect(api.ai.calls).toEqual([]);
  });

  it("records each run's attempt and start", async () => {
    const { client } = await guest({ pro: true });
    const created = await started(client);
    const before = Date.now();

    await api.importQueue.runAll();

    const [row] = await api.db
      .select()
      .from(schema.importJobs)
      .where(eq(schema.importJobs.id, created.id));
    expect(row).toMatchObject({ status: "ready", attempts: 1 });
    expect(row?.startedAt?.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });

  it("keeps a job waiting in a backlog processing, then runs it while a run still fits the window", async () => {
    const { client } = await guest({ pro: true });
    const created = await started(client);
    // Waited behind other jobs longer than one run may take, with room for one more run.
    await setJob(created.id, {
      createdAt: secondsAgo(IMPORT_RETRY_WINDOW_SECONDS - IMPORT_RUN_TIMEOUT_SECONDS - 60),
    });

    expect(await job(client, created.id)).toMatchObject({ status: "processing" });
    await api.importQueue.runAll();
    expect(await job(client, created.id)).toMatchObject({ status: "ready" });
  });

  it("doesn't start a run that could end after the app shows the job as failed", async () => {
    const { client } = await guest({ pro: true });
    const created = await started(client);
    await setJob(created.id, { createdAt: secondsAgo(IMPORT_RETRY_WINDOW_SECONDS - 60) });

    await api.importQueue.runAll();

    expect(api.ai.calls).toEqual([]);
    const [row] = await api.db
      .select()
      .from(schema.importJobs)
      .where(eq(schema.importJobs.id, created.id));
    expect(row).toMatchObject({ status: "processing", attempts: 0 });
  });

  it("tries a job again after a passing model error, and it can still succeed", async () => {
    const { client } = await guest({ pro: true });
    api.ai.failNext(1);
    const created = await started(client);

    await api.importQueue.runAll();

    expect(await job(client, created.id)).toMatchObject({ status: "ready" });
    const [row] = await api.db
      .select()
      .from(schema.importJobs)
      .where(eq(schema.importJobs.id, created.id));
    expect(row?.attempts).toBe(2);
  });

  it("fails a job for good once the model failed on every attempt", async () => {
    const { client } = await guest({ pro: true });
    api.ai.fail();
    const created = await started(client);

    await api.importQueue.runAll();

    expect(await job(client, created.id)).toMatchObject({ status: "failed", error: "failed" });
    expect(api.ai.calls).toHaveLength(IMPORT_JOB_ATTEMPTS);
  });
});
