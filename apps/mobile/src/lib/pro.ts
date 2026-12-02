import { track } from "./observability";
import { queryClient } from "./offline";
import { createProGate } from "./pro-gate";
import { getStoreSaysPro, presentPaywall, restorePurchases } from "./purchases";
import { apiUrl, session } from "./session";

// Pro on the client. Use `requirePro(feature)` before a Pro feature and `useIsPro()` (use-me.ts)
// to show Pro state. Never call `requirePro` from onboarding: the paywall must not appear there
// (PRD). Calls to Pro routes need nothing extra: a 403 `pro_required` opens the paywall (api.ts).

const ME = ["me"];

/** Server's view from the cached `GET /me`, or the store's right after a purchase. */
function isPro(): boolean {
  const me = queryClient.getQueryData<{ user: { isPro: boolean } }>(ME);
  return me?.user.isPro === true || getStoreSaysPro();
}

/** Asks the API to read Pro from RevenueCat now, then reloads the User. */
async function refreshPro(): Promise<void> {
  try {
    // Plain session fetch: api.ts imports this module, so importing the typed client would loop.
    await session.fetch(`${apiUrl}/me/pro/refresh`, { method: "POST" });
  } finally {
    await queryClient.invalidateQueries({ queryKey: ME });
  }
}

const gate = createProGate({
  isPro,
  presentPaywall: async (feature) => {
    track("paywall_shown", { feature });
    const outcome = await presentPaywall();
    track("paywall_closed", { feature, outcome });
    return outcome;
  },
  refresh: refreshPro,
});

/**
 * Resolves true when the User may use the Pro `feature` (one of `FEATURES` in the API).
 * Without Pro it shows the paywall and resolves true only after a purchase or restore.
 */
export const requirePro = gate.requirePro;

/**
 * Resolves true when the User may start an AI Import: Pro, or a Trial Import left (ADR 0049).
 * Before `GET /me` has loaded it lets the API decide; its 403 opens the paywall anyway.
 */
export async function requireAiImport(): Promise<boolean> {
  const me = queryClient.getQueryData<{ user: { trialImportsLeft: number } }>(ME);
  if (me === undefined || me.user.trialImportsLeft > 0) return true;
  return requirePro("ai-import");
}

/** Shows the paywall even if the app thinks the User has Pro: the API said otherwise. */
export const unlockPro = gate.unlock;

/** "Restore purchases": moves the store's purchases to this User, e.g. on a new device. */
export async function restorePro(): Promise<"pro" | "nothing" | "unavailable"> {
  const result = await restorePurchases();
  if (result === "pro") await refreshPro().catch(() => undefined);
  return result;
}
