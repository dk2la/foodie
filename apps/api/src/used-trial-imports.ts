import { createHmac } from "node:crypto";
import { type Db, schema } from "@foodie/db";
import { and, eq, inArray, lt, sql } from "drizzle-orm";

// Used Trial Imports outlive account deletion under a one-way hash of each linked sign-in
// (ADR 0068): deleting the account and linking the same sign-in again gives no new ones.

const { accounts, usedTrialImports, users } = schema;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Conn = Db | Tx;

/** Sign-ins whose used Trial Imports are remembered; email-only codes are `email`. */
const REMEMBERED_PROVIDERS = ["apple", "google"];

/** The one-way hashes of the User's linked sign-ins: Apple or Google `sub`, verified email. */
async function identityHashes(db: Conn, userId: string, secret: string): Promise<string[]> {
  const [user] = await db
    .select({ email: users.email, emailVerified: users.emailVerified })
    .from(users)
    .where(eq(users.id, userId));
  if (!user) return [];
  const linked = await db
    .select({ providerId: accounts.providerId, accountId: accounts.accountId })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), inArray(accounts.providerId, REMEMBERED_PROVIDERS)));
  const identities = linked.map((a) => `${a.providerId}:${a.accountId}`);
  // A Guest's placeholder email is never verified.
  if (user.emailVerified) identities.push(`email:${user.email.trim().toLowerCase()}`);
  return identities.map((identity) => createHmac("sha256", secret).update(identity).digest("hex"));
}

/** On account deletion, before the User goes: keeps their used Trial Imports per sign-in. */
export async function rememberUsedTrialImports(
  tx: Conn,
  userId: string,
  secret: string,
): Promise<void> {
  const [user] = await tx
    .select({ used: users.trialImportsUsed })
    .from(users)
    .where(eq(users.id, userId));
  if (!user?.used) return;
  const hashes = await identityHashes(tx, userId, secret);
  if (!hashes.length) return;
  await tx
    .insert(usedTrialImports)
    .values(hashes.map((identityHash) => ({ identityHash, used: user.used })))
    .onConflictDoUpdate({
      target: usedTrialImports.identityHash,
      set: {
        used: sql`greatest(${usedTrialImports.used}, excluded.used)`,
        updatedAt: new Date(),
      },
    });
}

/** When a sign-in is linked: the User's used Trial Imports become the highest remembered. */
export async function applyUsedTrialImports(db: Db, userId: string, secret: string): Promise<void> {
  const hashes = await identityHashes(db, userId, secret);
  if (!hashes.length) return;
  const [remembered] = await db
    .select({ used: sql<number | null>`max(${usedTrialImports.used})` })
    .from(usedTrialImports)
    .where(inArray(usedTrialImports.identityHash, hashes));
  const used = remembered?.used;
  if (used == null) return;
  await db
    .update(users)
    .set({ trialImportsUsed: used })
    .where(and(eq(users.id, userId), lt(users.trialImportsUsed, used)));
}
