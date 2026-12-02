import Constants from "expo-constants";
import { Platform } from "react-native";
import Purchases, { type CustomerInfo } from "react-native-purchases";
import RevenueCatUI, { PAYWALL_RESULT } from "react-native-purchases-ui";
import type { PaywallOutcome } from "./pro-gate";
import { revenueCatKeyFrom } from "./purchases-config";

// RevenueCat: the store purchase and the paywall (docs/pro.md). The RevenueCat app user id is
// our User id, so the webhook and `POST /me/pro/refresh` find the purchase (ADR 0014).
// Without a key in the build (local runs, forks) everything here is a no-op.

/** The RevenueCat entitlement that unlocks Pro (GLOSSARY: Pro). */
const PRO = "pro";

const apiKey = revenueCatKeyFrom(Constants.expoConfig?.extra, Platform.OS);

let currentUserId: string | null = null;
let storeSaysPro = false;
const listeners = new Set<() => void>();

function update(info: CustomerInfo) {
  const next = info.entitlements.active[PRO] !== undefined;
  if (next === storeSaysPro) return;
  storeSaysPro = next;
  for (const listener of listeners) listener();
}

/** Ties purchases to the User: configures RevenueCat on first call, switches User after that. */
export async function startPurchases(userId: string): Promise<void> {
  if (!apiKey || userId === currentUserId) return;
  if (currentUserId === null) {
    Purchases.configure({ apiKey, appUserID: userId });
    Purchases.addCustomerInfoUpdateListener(update);
    currentUserId = userId;
    update(await Purchases.getCustomerInfo());
  } else {
    currentUserId = userId;
    update((await Purchases.logIn(userId)).customerInfo);
  }
}

/** Whether the store says this User has Pro; true right after a purchase, before the API knows. */
export function getStoreSaysPro(): boolean {
  return storeSaysPro;
}

export function subscribeStoreSaysPro(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Shows the RevenueCat paywall of the current offering (`default`) unless the User has Pro. */
export async function presentPaywall(): Promise<PaywallOutcome> {
  if (currentUserId === null) return "unavailable";
  try {
    const result = await RevenueCatUI.presentPaywallIfNeeded({
      requiredEntitlementIdentifier: PRO,
      displayCloseButton: true,
    });
    switch (result) {
      case PAYWALL_RESULT.PURCHASED:
        return "purchased";
      case PAYWALL_RESULT.RESTORED:
        return "restored";
      case PAYWALL_RESULT.NOT_PRESENTED:
        return "already-pro";
      case PAYWALL_RESULT.CANCELLED:
        return "cancelled";
      default:
        return "error";
    }
  } catch {
    return "error";
  }
}

/**
 * Restores the store's purchases to the current User, e.g. on a new device. RevenueCat moves
 * them from the User who bought them. Resolves whether the User has Pro afterwards.
 */
export async function restorePurchases(): Promise<"pro" | "nothing" | "unavailable"> {
  if (currentUserId === null) return "unavailable";
  const info = await Purchases.restorePurchases();
  update(info);
  return info.entitlements.active[PRO] ? "pro" : "nothing";
}
