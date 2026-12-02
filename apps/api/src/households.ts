import { type Db, schema } from "@foodie/db";
import { DEFAULT_MEAL_SLOTS } from "@foodie/shared";
import { eq } from "drizzle-orm";

const { households, mealSlots, members } = schema;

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
    // The default Meal Slots; the app names them in the UI language (ADR 0027).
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
 * Deletes the Household the User is a Member of, with everything it owns.
 * Used when a Guest switches to another User and is discarded (ADR 0021).
 */
export async function deleteHouseholdOf(db: Db, userId: string): Promise<void> {
  const [member] = await db
    .select({ householdId: members.householdId })
    .from(members)
    .where(eq(members.userId, userId));
  if (member) await db.delete(households).where(eq(households.id, member.householdId));
}
