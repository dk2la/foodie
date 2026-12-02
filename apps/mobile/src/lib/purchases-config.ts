/**
 * Reads the RevenueCat public SDK key for this platform that `app.config.ts` puts into `extra`
 * at build time. Undefined (local runs, forks, builds without keys) keeps purchases off.
 */
export function revenueCatKeyFrom(
  extra: Record<string, unknown> | undefined,
  platform: string,
): string | undefined {
  const key =
    platform === "ios"
      ? extra?.revenueCatAppleKey
      : platform === "android"
        ? extra?.revenueCatGoogleKey
        : undefined;
  return typeof key === "string" && key !== "" ? key : undefined;
}
