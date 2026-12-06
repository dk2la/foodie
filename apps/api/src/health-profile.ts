import { type Db, schema } from "@foodie/db";
import {
  type ActivityLevel,
  type Allergy,
  type DailyTargetsResult,
  type DietType,
  dailyTargets,
  type Goal,
  HEALTH_CONSENT_VERSION,
  type HealthProfileInput,
  healthConsentInput,
  healthProfileInput,
  type Pace,
  type RedFlagCondition,
  type Sex,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import { and, eq, inArray, sql } from "drizzle-orm";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import type { CallerEnv } from "./caller.js";
import { getLanguage } from "./language.js";
import { requireDb } from "./require-db.js";

const { conversations, healthProfiles, dislikedProducts, productNames, products } = schema;

/** The Health Profile as the API returns it. */
export type HealthProfile = {
  consent: { version: string; givenAt: string };
  sex: Sex | null;
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
  activityLevel: ActivityLevel | null;
  goal: Goal | null;
  pace: Pace | null;
  bodyFatPercent: number | null;
  dietType: DietType | null;
  allergies: Allergy[];
  redFlags: RedFlagCondition[];
  dislikedProducts: { id: string; name: string }[];
  /**
   * Computed from the fields above by `@foodie/shared` (ADR 0006). Returned by the API
   * because the app cannot run shared code yet; the API stays the single place it runs.
   */
  dailyTargets: DailyTargetsResult;
};

/**
 * The caller's own Health Profile (ADR 0007: personal data of the User, not the Household).
 * Nothing is stored before consent; withdrawing consent deletes everything (ADR 0018).
 */
export function healthProfileRoutes(db: Db | null, authed: MiddlewareHandler<CallerEnv>) {
  return new Hono<CallerEnv>()
    .use(authed)
    .get("/", async (c) => {
      const healthProfile = await loadHealthProfile(requireDb(db), c.var.caller.userId);
      return c.json({ healthProfile }, 200);
    })
    .put("/", zValidator("json", healthProfileInput, invalidInput), async (c) => {
      const conn = requireDb(db);
      const { userId } = c.var.caller;
      const result = await saveHealthProfile(conn, userId, c.req.valid("json"));
      if (result === "no_consent") return c.json({ error: "consent_required" as const }, 403);
      if (result === "consent_outdated") return c.json({ error: "consent_outdated" as const }, 403);
      if (result === "unknown_product") return c.json({ error: "unknown_product" as const }, 400);
      return c.json({ healthProfile: await loadHealthProfile(conn, userId) }, 200);
    })
    .put("/consent", zValidator("json", healthConsentInput, invalidInput), async (c) => {
      const conn = requireDb(db);
      const { userId } = c.var.caller;
      const consent = {
        consentVersion: c.req.valid("json").version,
        consentedAt: new Date(),
      };
      await conn
        .insert(healthProfiles)
        .values({ userId, ...consent })
        .onConflictDoUpdate({ target: healthProfiles.userId, set: consent });
      return c.json({ healthProfile: await loadHealthProfile(conn, userId) }, 200);
    })
    .delete("/consent", async (c) => {
      const { userId } = c.var.caller;
      await requireDb(db).transaction(async (tx) => {
        // Disliked Products go with the row (ON DELETE CASCADE).
        await tx.delete(healthProfiles).where(eq(healthProfiles.userId, userId));
        // Nutritionist Conversations discussed the health data: they go too, with their
        // messages and Proposals (ON DELETE CASCADE, ADR 0018).
        await tx.delete(conversations).where(eq(conversations.userId, userId));
      });
      return c.json({ healthProfile: null }, 200);
    });
}

/** Answers 400 without echoing the submitted values, so health data stays out of logs. */
function invalidInput(result: { success: boolean }, c: Context) {
  if (!result.success) return c.json({ error: "invalid_input" as const }, 400);
}

async function saveHealthProfile(
  db: Db,
  userId: string,
  input: HealthProfileInput,
): Promise<"saved" | "no_consent" | "consent_outdated" | "unknown_product"> {
  const { dislikedProductIds, ...fields } = input;
  const productIds = [...new Set(dislikedProductIds)];
  if (productIds.length) {
    const found = await db
      .select({ id: products.id })
      .from(products)
      .where(inArray(products.id, productIds));
    if (found.length !== productIds.length) return "unknown_product";
  }

  return db.transaction(async (tx) => {
    // Health fields are stored only under consent to the current text (ADR 0018).
    const [updated] = await tx
      .update(healthProfiles)
      .set({ ...fields, updatedAt: new Date() })
      .where(
        and(
          eq(healthProfiles.userId, userId),
          eq(healthProfiles.consentVersion, HEALTH_CONSENT_VERSION),
        ),
      )
      .returning({ userId: healthProfiles.userId });
    if (!updated) {
      const [consent] = await tx
        .select({ userId: healthProfiles.userId })
        .from(healthProfiles)
        .where(eq(healthProfiles.userId, userId));
      return consent ? "consent_outdated" : "no_consent";
    }

    await tx.delete(dislikedProducts).where(eq(dislikedProducts.userId, userId));
    if (productIds.length) {
      await tx
        .insert(dislikedProducts)
        .values(productIds.map((productId) => ({ userId, productId })));
    }
    return "saved";
  });
}

export async function loadHealthProfile(
  db: Pick<Db, "select">,
  userId: string,
): Promise<HealthProfile | null> {
  const [row] = await db.select().from(healthProfiles).where(eq(healthProfiles.userId, userId));
  if (!row) return null;
  // Named in the User's UI language, falling back to English, as in Product search.
  const language = (await getLanguage(db, userId)) ?? "en";
  const name = sql<string>`coalesce(${productNames.name}, ${products.name})`;
  const disliked = await db
    .select({ id: products.id, name })
    .from(dislikedProducts)
    .innerJoin(products, eq(products.id, dislikedProducts.productId))
    .leftJoin(
      productNames,
      and(eq(productNames.productId, products.id), eq(productNames.language, language)),
    )
    .where(eq(dislikedProducts.userId, userId))
    .orderBy(name);
  const fields = {
    sex: row.sex as Sex | null,
    age: row.age,
    heightCm: row.heightCm,
    weightKg: row.weightKg,
    activityLevel: row.activityLevel as ActivityLevel | null,
    goal: row.goal as Goal | null,
    pace: row.pace as Pace | null,
    bodyFatPercent: row.bodyFatPercent,
    dietType: row.dietType as DietType | null,
    allergies: row.allergies as Allergy[],
    redFlags: row.redFlags as RedFlagCondition[],
  };
  return {
    consent: { version: row.consentVersion, givenAt: row.consentedAt.toISOString() },
    ...fields,
    dislikedProducts: disliked,
    dailyTargets: dailyTargets(fields),
  };
}
