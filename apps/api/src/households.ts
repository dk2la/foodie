import { type Db, schema } from "@foodie/db";
import { DEFAULT_MEAL_SLOTS } from "@foodie/shared";
import { eq, sql } from "drizzle-orm";
import { type PhotoStore, photoObjectKeys } from "./photos.js";

const { households, mealSlots, members } = schema;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Returns the Household the User is a Member of, creating Household and Member if the User has none.
 * Runs when a User is created; also called on lookup so a User can never be left without one.
 */
export async function ensureHousehold(db: Db, userId: string): Promise<{ householdId: string }> {
  const [existing] = await db
    .select({ householdId: members.householdId })
    .from(members)
    .where(eq(members.userId, userId));
  if (existing) return existing;

  return db.transaction(async (tx) => {
    const [household] = await tx.insert(households).values({}).returning({ id: households.id });
    if (!household) throw new Error("Household insert returned no row");
    await tx.insert(members).values({ householdId: household.id, userId });
    // The default Meal Slots; the app names them in the UI language (ADR 0031).
    await tx.insert(mealSlots).values(
      DEFAULT_MEAL_SLOTS.map((defaultName, position) => ({
        householdId: household.id,
        position,
        defaultName,
      })),
    );
    return { householdId: household.id };
  });
}

/**
 * Deletes the Households the User is the only Member of, with everything they own: their Recipe
 * photos first (ADR 0030), then the rows, which cascade. Used when a Guest switches to another
 * User and is discarded (ADR 0021), and by account deletion (ADR 0017), which passes `alsoInTx`
 * to delete the User in the same transaction as the Households.
 *
 * Photos live outside Postgres: if deleting them fails, no row is deleted and the caller can retry.
 */
export async function deleteOwnHouseholds(
  db: Db,
  userId: string,
  photos: PhotoStore | null,
  alsoInTx?: (tx: Tx) => Promise<void>,
): Promise<void> {
  // Households shared with other Members stay theirs; v1 Households always have one Member.
  const own = sql`
    select h.id from households h
    where h.id in (select household_id from members where user_id = ${userId})
      and not exists (
        select 1 from members m where m.household_id = h.id and m.user_id <> ${userId}
      )
  `;
  const photoRows = await db.execute<{ photo_key: string }>(sql`
    select photo_key from recipes
    where photo_key is not null and household_id in (${own})
  `);
  if (photoRows.length) {
    if (!photos) throw new Error("Recipe photos exist but no photo store is configured");
    await photos.delete(photoRows.flatMap((r) => photoObjectKeys(r.photo_key)));
  }

  await db.transaction(async (tx) => {
    await tx.execute(sql`delete from households where id in (${own})`);
    await alsoInTx?.(tx);
  });
}
