import { APP, RECIPE_LINK_PATH } from "./config.ts";

/**
 * Who may open Recipe Links (ADR 0031). Team ID and certificate fingerprints come from the
 * owner's Apple and Google accounts (docs/site.md); the deploy passes them as repository
 * variables. Not secrets: the files they go into are public.
 */
export interface AppLinkIds {
  /** Apple Developer Team ID; null until the owner sets APPLE_TEAM_ID. */
  appleTeamId: string | null;
  /** SHA-256 fingerprints of the Android signing certificates; empty until ANDROID_CERT_SHA256 is set. */
  androidCertFingerprints: string[];
}

const TEAM_ID = /^[A-Z0-9]{10}$/;
const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/**
 * Reads `APPLE_TEAM_ID` and `ANDROID_CERT_SHA256` (comma-separated). A missing value turns its
 * file off; a malformed one fails the build, since a wrong file silently breaks every link.
 */
export function appLinkIdsFrom(env: Record<string, string | undefined>): AppLinkIds {
  const teamId = env.APPLE_TEAM_ID?.trim() || null;
  if (teamId && !TEAM_ID.test(teamId)) {
    throw new Error(`APPLE_TEAM_ID must be 10 letters or digits, got "${teamId}"`);
  }
  const fingerprints = (env.ANDROID_CERT_SHA256 ?? "")
    .split(",")
    .map((f) => f.trim().toUpperCase())
    .filter(Boolean);
  for (const f of fingerprints) {
    if (!FINGERPRINT.test(f)) {
      throw new Error(
        `ANDROID_CERT_SHA256 must be colon-separated SHA-256 fingerprints, got "${f}"`,
      );
    }
  }
  return { appleTeamId: teamId, androidCertFingerprints: fingerprints };
}

/** `/.well-known/apple-app-site-association`: iOS opens Recipe Links in the app. */
export function appleAppSiteAssociation(teamId: string) {
  return {
    applinks: {
      details: [
        {
          appIDs: [`${teamId}.${APP.iosBundleId}`],
          components: [{ "/": `${RECIPE_LINK_PATH}*`, comment: "Recipe Links" }],
        },
      ],
    },
  };
}

/** `/.well-known/assetlinks.json`: Android verifies the app may open this site's links. */
export function assetLinks(fingerprints: string[]) {
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: APP.androidPackage,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}
