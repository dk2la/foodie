import { type Db, schema } from "@foodie/db";
import { eq } from "drizzle-orm";
import { deleteOwnHouseholds } from "./households.js";
import type { PhotoStore } from "./photos.js";
import type { SubscriberDeleter } from "./revenuecat.js";
import { rememberUsedTrialImports } from "./used-trial-imports.js";

/** What account deletion reaches outside the User's rows. */
export type AccountDeletionDeps = {
  photos: PhotoStore | null;
  deleteSubscriber: SubscriberDeleter | null;
  /** TRIAL_IMPORT_HMAC_SECRET: keeps used Trial Imports per linked sign-in (ADR 0068); null: off. */
  trialImportSecret: string | null;
};

const { users } = schema;

/**
 * Deletes the User and everything they own (ADR 0017): the Households they are the only Member of,
 * with their Recipe photos, then the User. Every table holding user data references `users` or
 * `households` (directly or through another owned table) with ON DELETE CASCADE, so Postgres
 * removes the rest, sessions included. `account.test.ts` fails when a table breaks that rule.
 *
 * Data outside Postgres is deleted first, the RevenueCat subscriber and the Recipe photos: if
 * that fails the account stays and deletion can be retried. PostHog events stay (ADR 0058).
 * Used Trial Imports are kept under a hash of each linked sign-in (ADR 0068).
 */
export async function deleteAccount(
  db: Db,
  userId: string,
  { photos, deleteSubscriber, trialImportSecret }: AccountDeletionDeps,
): Promise<void> {
  await deleteSubscriber?.(userId);
  await deleteOwnHouseholds(db, userId, photos, async (tx) => {
    if (trialImportSecret) await rememberUsedTrialImports(tx, userId, trialImportSecret);
    await tx.delete(users).where(eq(users.id, userId));
  });
}
