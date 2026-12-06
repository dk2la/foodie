import type { Db } from "@foodie/db";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { deleteAccount } from "./account.js";
import { accountDeletionRoutes } from "./account-deletion.js";
import { type AiConfig, createAiGateway } from "./ai.js";
import { importJobRunner } from "./ai-import/ai-import.js";
import type { ImportQueueFactory } from "./ai-import/import-queue.js";
import { aiImportAccess, trialImportsLeft } from "./ai-import/trial-imports.js";
import {
  type AudioFetcher,
  noAudioFetcher,
  noVideoFetcher,
  type VideoFetcher,
} from "./ai-import/video.js";
import type { Auth } from "./auth.js";
import { requireCaller } from "./caller.js";
import { catalogLinkRoutes, catalogRoutes } from "./catalog.js";
import { favoritesRoutes } from "./favorites.js";
import { healthProfileRoutes } from "./health-profile.js";
import { getLanguage, parseLanguageEdit, saveLanguage } from "./language.js";
import { mealPlanRoutes } from "./meal-plan.js";
import { mealSlotRoutes } from "./meal-slots.js";
import { notificationSettingsRoutes } from "./notification-settings.js";
import { conversationsRoutes } from "./nutritionist/conversations.js";
import { reportError } from "./observability.js";
import { requireOriginSecret } from "./origin-secret.js";
import { pantryStaplesRoutes } from "./pantry-staples.js";
import type { PhotoStore } from "./photos.js";
import { planTemplateRoutes } from "./plan-templates.js";
import {
  hasEntitlement,
  type ProConfig,
  proGuard,
  refreshEntitlement,
  revenueCatWebhook,
} from "./pro.js";
import { productsRoutes } from "./products.js";
import { noNotify, type PushSender, pushNotifier, pushTokenRoutes } from "./push.js";
import { recipesRoutes } from "./recipes.js";
import { shoppingListRoutes } from "./shopping-list.js";
import { createPageFetcher, type PageFetcher } from "./site-import/fetch-page.js";
import { importsRoutes } from "./site-import/site-import.js";

export interface AppDeps {
  /** Null when DATABASE_URL is not set: the API still starts, database routes answer 503. */
  db: Db | null;
  /** Null exactly when `db` is. */
  auth: Auth | null;
  /** Webhook secret and free features; by default the webhook is off and every feature is Pro only. */
  pro?: ProConfig;
  /** Where Recipe photos are stored; null or absent turns photo uploads off (503). */
  photos?: PhotoStore | null;
  /** TRIAL_IMPORT_HMAC_SECRET: used Trial Imports outlive account deletion (ADR 0068); null: off. */
  trialImportSecret?: string | null;
  /** Models per AI task; null (the default) without OPENROUTER_API_KEY: AI routes answer 503. */
  ai?: AiConfig | null;
  /** Fetches pages for Site Import; tests serve saved HTML instead of the network. */
  fetchPage?: PageFetcher;
  /**
   * Starts AI Import jobs: SQS to the worker Lambda in production, in this process in dev, a
   * queue the test drains in tests. Null (the default): starting an AI Import answers 503.
   */
  importQueue?: ImportQueueFactory | null;
  /** Reads video links for jobs run in this process; the API has no yt-dlp, so by default none. */
  fetchVideo?: VideoFetcher;
  /** Downloads video audio for jobs run in this process; the API has no yt-dlp or ffmpeg. */
  fetchAudio?: AudioFetcher;
  /** Sends push notifications (Expo Push in production); null (the default): none go out. */
  push?: PushSender | null;
  /**
   * The secret CloudFront sends in `x-origin-secret`; when set, every request without it answers
   * 403, so the Function URL is reachable only through CloudFront. Null or absent: no check.
   */
  originSecret?: string | null;
}

const PRO_DEFAULTS: ProConfig = {
  webhookAuth: null,
  freeFeatures: new Set(),
  subscriberLookup: null,
  deleteSubscriber: null,
};

export function createApp({
  db,
  auth,
  pro = PRO_DEFAULTS,
  ai = null,
  photos = null,
  trialImportSecret = null,
  fetchPage = createPageFetcher(),
  importQueue = null,
  fetchVideo = noVideoFetcher,
  fetchAudio = noAudioFetcher,
  push = null,
  originSecret = null,
}: AppDeps) {
  const authed = requireCaller(auth, db);
  const requirePro = proGuard(db, pro);
  const aiGateway = db && ai ? createAiGateway(db, ai) : null;
  // Without a database no job can be stored, so the runner is never reached.
  const notify = db && push ? pushNotifier(db, push) : noNotify;
  const runJob = db
    ? importJobRunner(db, { ai: aiGateway, fetchVideo, fetchAudio, notify })
    : async () => {};
  const queue = importQueue ? importQueue(runJob) : null;

  return new Hono()
    .use(requireOriginSecret(originSecret))
    .get("/health", (c) =>
      c.json({ status: "ok" as const, commit: process.env.GIT_COMMIT ?? "unknown" }),
    )
    .on(["GET", "POST"], "/api/auth/*", (c) =>
      auth ? auth.handler(c.req.raw) : c.json({ error: "database is not configured" }, 503),
    )
    .get("/me", authed, async (c) => {
      const { userId, householdId, isGuest } = c.var.caller;
      // authed guarantees db; the guard keeps the type narrow.
      const [isPro, language, trialImports] = db
        ? await Promise.all([
            hasEntitlement(db, userId),
            getLanguage(db, userId),
            trialImportsLeft(db, userId),
          ])
        : [false, null, 0];
      return c.json(
        {
          user: {
            id: userId,
            isGuest,
            isPro,
            // FREE_FEATURES: open to everyone right now; the app's Pro gate lets them through.
            freeFeatures: [...pro.freeFeatures],
            language,
            // AI Imports left without Pro (shown to free users).
            trialImportsLeft: trialImports,
          },
          household: { id: householdId },
        },
        200,
      );
    })
    .delete("/me", authed, async (c) => {
      // Account deletion: the User, their Household and all their data. The app confirms first.
      // `authed` answers 503 without a database, so `db` is set here.
      if (db)
        await deleteAccount(db, c.var.caller.userId, {
          photos,
          deleteSubscriber: pro.deleteSubscriber,
          trialImportSecret,
        });
      return c.json({ deleted: true as const }, 200);
    })
    .post("/me/pro/refresh", authed, async (c) => {
      // The app calls this after a purchase or restore, so Pro opens without waiting for the webhook.
      if (!db || !pro.subscriberLookup) {
        return c.json({ error: "refresh is not configured" as const }, 503);
      }
      const isPro = await refreshEntitlement(db, pro.subscriberLookup, c.var.caller.userId);
      return c.json({ isPro }, 200);
    })
    .put(
      "/me/language",
      authed,
      validator("json", (body, c) => {
        const edit = parseLanguageEdit(body);
        return "error" in edit ? c.json({ error: edit.error }, 400) : edit;
      }),
      async (c) => {
        if (!db) return c.json({ error: "database is not configured" as const }, 503);
        const { language: requested, changedAt } = c.req.valid("json");
        const { userId } = c.var.caller;
        const language = await saveLanguage(db, userId, requested, new Date(changedAt));
        return c.json({ language }, 200);
      },
    )
    .route("/push-tokens", pushTokenRoutes(db, authed))
    .route("/notification-settings", notificationSettingsRoutes(db, authed))
    .route("/webhooks", revenueCatWebhook(db, pro))
    .route("/products", productsRoutes(db, authed))
    .route(
      "/recipes",
      recipesRoutes(
        db,
        authed,
        { requirePro: requirePro("recipe-translation"), ai: aiGateway },
        photos,
      ),
    )
    .route(
      "/imports",
      importsRoutes(db, authed, fetchPage, {
        requireAccess: aiImportAccess(db, pro),
        ai: aiGateway,
        queue,
      }),
    )
    .route("/catalog", catalogRoutes(db, authed, photos))
    .route("/favorites", favoritesRoutes(db, authed, photos))
    .route("/links/catalog", catalogLinkRoutes(db))
    .route(
      "/account-deletion",
      accountDeletionRoutes(db, auth, {
        photos,
        deleteSubscriber: pro.deleteSubscriber,
        trialImportSecret,
      }),
    )
    .route("/health-profile", healthProfileRoutes(db, authed))
    .route("/meal-plan", mealPlanRoutes(db, authed))
    .route("/meal-slots", mealSlotRoutes(db, authed))
    .route("/plan-templates", planTemplateRoutes(db, authed))
    .route("/shopping-list", shoppingListRoutes(db, authed))
    .route("/pantry-staples", pantryStaplesRoutes(db, authed))
    .route(
      "/conversations",
      conversationsRoutes(db, authed, { requirePro: requirePro("nutritionist"), ai: aiGateway }),
    )
    .onError(reportError);
}

export type AppType = ReturnType<typeof createApp>;
export type { HealthProfile } from "./health-profile.js";
