import { type Db, schema } from "@foodie/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { anonymous, bearer, emailOTP } from "better-auth/plugins";
import { and, eq, exists, or } from "drizzle-orm";
import type { SendEmailCode } from "./email.js";
import { deleteOwnHouseholds, ensureHousehold } from "./households.js";
import type { PhotoStore } from "./photos.js";
import { applyUsedTrialImports } from "./used-trial-imports.js";

const DAY_SECONDS = 24 * 60 * 60;

export type AuthConfig = {
  db: Db;
  /** BETTER_AUTH_SECRET: signs session tokens. */
  secret: string;
  /** Public URL of the API; inferred from requests when absent. */
  baseURL?: string | undefined;
  /** Accepted audiences of Sign in with Apple ID tokens (the iOS bundle ID). Apple is off when empty. */
  appleClientIds?: string[] | undefined;
  /** Accepted audiences of Google ID tokens (web and iOS OAuth client IDs). Google is off when empty. */
  googleClientIds?: string[] | undefined;
  /** Delivers one-time sign-in codes by email. */
  sendEmailCode: SendEmailCode;
  /** Where Recipe photos are stored, so a discarded Guest's photos go with it (ADR 0030). */
  photos?: PhotoStore | null | undefined;
  /** TRIAL_IMPORT_HMAC_SECRET: linking a sign-in applies its remembered Trial Imports (ADR 0068). */
  trialImportSecret?: string | null | undefined;
  /** Tests only: replaces the providers' ID token signature check. */
  verifyIdToken?: ((token: string) => Promise<boolean>) | undefined;
};

/**
 * Better Auth inside the API (ADR 0003). The app starts as a Guest via `POST /api/auth/sign-in/anonymous`
 * and sends the returned `set-auth-token` as `Authorization: Bearer <token>` on every call.
 *
 * A Guest links a sign-in method to the same User (ADR 0021): Apple or Google through
 * `POST /api/auth/link-social` with a native ID token, email through
 * `POST /api/auth/email-otp/request-email-change` + `/email-otp/change-email` with a one-time code.
 * When the identity already belongs to another User, linking answers 409; the app then offers to
 * switch to that User (`/sign-in/social`, `/sign-in/email-otp`), which discards the Guest.
 */
export function createAuth(config: AuthConfig) {
  const { db, secret, baseURL, sendEmailCode, photos = null, trialImportSecret = null } = config;
  /** A sign-in was linked: end the Guest, and apply the Trial Imports used under it before. */
  const linked = async (userId: string) => {
    await endGuestIfLinked(db, userId);
    if (trialImportSecret) await applyUsedTrialImports(db, userId, trialImportSecret);
  };

  // Bound after the instance exists: the email conflict check calls its own endpoints.
  const signInCode = {
    send: async (_email: string): Promise<void> => {},
    isValid: async (_email: string, _otp: string): Promise<boolean> => false,
  };

  const auth = betterAuth({
    secret,
    baseURL,
    basePath: "/api/auth",
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.users,
        session: schema.sessions,
        account: schema.accounts,
        verification: schema.verifications,
      },
    }),
    // A Guest has nothing but the session to get back in, so keep it alive while the app is used.
    session: { expiresIn: 365 * DAY_SECONDS, updateAge: DAY_SECONDS },
    socialProviders: socialProviders(config),
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: ["apple", "google"],
        // A Guest's email is a placeholder, so it never matches the identity's.
        allowDifferentEmails: true,
      },
    },
    plugins: [
      anonymous({
        generateName: () => "Guest",
        schema: { user: { fields: { isAnonymous: "isGuest" } } },
        // Runs only when a Guest chose to switch to an existing User; the plugin then deletes
        // the Guest, and with it goes the Guest's Household and its photos. Nothing is merged.
        onLinkAccount: async ({ anonymousUser }) => {
          await deleteOwnHouseholds(db, anonymousUser.user.id, photos);
        },
      }),
      bearer(),
      emailOTP({
        // Email only signs in to Users who linked it; a new email is linked through change-email.
        disableSignUp: true,
        changeEmail: { enabled: true },
        sendVerificationOTP: ({ email, otp }) => sendEmailCode(email, otp),
      }),
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (
          ctx.path !== "/email-otp/request-email-change" &&
          ctx.path !== "/email-otp/change-email"
        ) {
          return;
        }
        const newEmail = (ctx.body as { newEmail?: unknown } | undefined)?.newEmail;
        if (typeof newEmail !== "string") return;
        const owner = await ctx.context.internalAdapter.findUserByEmail(newEmail.toLowerCase());
        if (!owner) return;

        // The email belongs to another User. Better Auth would silently send nothing; send a
        // sign-in code instead, so whoever owns the mailbox can choose to switch to that User.
        if (ctx.path === "/email-otp/request-email-change") {
          await signInCode.send(newEmail);
        }
        // Only someone holding a valid code learns the email is taken.
        if (ctx.path === "/email-otp/change-email") {
          const otp = (ctx.body as { otp?: unknown }).otp;
          if (typeof otp === "string" && (await signInCode.isValid(newEmail, otp))) {
            throw new APIError("CONFLICT", {
              code: "EMAIL_ALREADY_LINKED",
              message: "This email already belongs to another User",
            });
          }
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await ensureHousehold(db, user.id);
          },
        },
        update: {
          after: async (user) => {
            await linked(user.id);
          },
        },
      },
      account: {
        create: {
          after: async (account) => {
            await linked(account.userId);
          },
        },
      },
    },
    telemetry: { enabled: false },
  });

  signInCode.send = async (email) => {
    await auth.api.sendVerificationOTP({ body: { email, type: "sign-in" } });
  };
  signInCode.isValid = async (email, otp) => {
    try {
      // Does not use the code up, so the same code can then sign in.
      await auth.api.checkVerificationOTP({ body: { email, type: "sign-in", otp } });
      return true;
    } catch {
      return false;
    }
  };

  return auth;
}

function socialProviders({ appleClientIds, googleClientIds, verifyIdToken }: AuthConfig) {
  // The app signs in natively and sends the ID token, so no client secret or redirect is needed.
  const common = {
    // Signing in only reaches Users who already linked the identity; a Guest links it instead.
    disableImplicitSignUp: true,
    ...(verifyIdToken ? { verifyIdToken } : {}),
  };
  return {
    ...(appleClientIds?.length
      ? { apple: { ...common, clientId: appleClientIds[0] as string, audience: appleClientIds } }
      : {}),
    ...(googleClientIds?.length ? { google: { ...common, clientId: googleClientIds } } : {}),
  };
}

/** GLOSSARY: a Guest is a User with no linked sign-in method (an identity or a verified email). */
async function endGuestIfLinked(db: Db, userId: string): Promise<void> {
  const { users, accounts } = schema;
  await db
    .update(users)
    .set({ isGuest: false })
    .where(
      and(
        eq(users.id, userId),
        eq(users.isGuest, true),
        or(
          eq(users.emailVerified, true),
          exists(db.select().from(accounts).where(eq(accounts.userId, users.id))),
        ),
      ),
    );
}

export type Auth = ReturnType<typeof createAuth>;
