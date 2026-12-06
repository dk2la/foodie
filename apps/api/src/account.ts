import { type Db, schema } from "@foodie/db";
import { eq } from "drizzle-orm";
import { deleteOwnHouseholds } from "./households.js";
import type { PhotoStore } from "./photos.js";

const { users } = schema;

/**
 * Deletes the User and everything they own (ADR 0017): the Households they are the only Member of,
 * with their Recipe photos, then the User. Every table holding user data references `users` or
 * `households` (directly or through another owned table) with ON DELETE CASCADE, so Postgres
 * removes the rest, sessions included. `account.test.ts` fails when a table breaks that rule.
 *
 * Data outside Postgres is deleted first: if that fails the account stays and deletion can be
 * retried.
 */
export async function deleteAccount(
  db: Db,
  userId: string,
  photos: PhotoStore | null,
): Promise<void> {
  await deleteOwnHouseholds(db, userId, photos, async (tx) => {
    await tx.delete(users).where(eq(users.id, userId));
  });
}
