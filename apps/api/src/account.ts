import { type Db, schema } from "@foodie/db";
import { eq, sql } from "drizzle-orm";
import { type PhotoStore, photoObjectKeys } from "./photos.js";

const { users } = schema;

/**
 * Deletes the User and everything they own (ADR 0017): the Households they are the only Member of,
 * then the User. Every table holding user data references `users` or `households` (directly or
 * through another owned table) with ON DELETE CASCADE, so Postgres removes the rest, sessions
 * included. `account.test.ts` fails when a table breaks that rule.
 *
 * Recipe photos live outside Postgres, so their files are deleted first: if that fails the
 * account stays and deletion can be retried.
 */
export async function deleteAccount(
  db: Db,
  userId: string,
  photos: PhotoStore | null,
): Promise<void> {
  // Households shared with other Members stay theirs; v1 Households always have one Member.
  const ownHouseholds = sql`
    select h.id from households h
    where h.id in (select household_id from members where user_id = ${userId})
      and not exists (
        select 1 from members m where m.household_id = h.id and m.user_id <> ${userId}
      )
  `;
  const photoRows = await db.execute<{ photo_key: string }>(sql`
    select photo_key from recipes
    where photo_key is not null and household_id in (${ownHouseholds})
  `);
  if (photoRows.length) {
    if (!photos) throw new Error("Recipe photos exist but no photo store is configured");
    await photos.delete(photoRows.flatMap((r) => photoObjectKeys(r.photo_key)));
  }

  await db.transaction(async (tx) => {
    await tx.execute(sql`delete from households where id in (${ownHouseholds})`);
    await tx.delete(users).where(eq(users.id, userId));
  });
}
