// The client side of Pro (ADR 0008, 0014): a feature asks for Pro, and a User without it
// sees the paywall. Kept free of React Native so it can be tested on its own.

/** How the paywall ended. `already-pro`: the store already has Pro, so it was not shown. */
export type PaywallOutcome =
  | "purchased"
  | "restored"
  | "already-pro"
  | "cancelled"
  | "error"
  | "unavailable";

const UNLOCKING: ReadonlySet<PaywallOutcome> = new Set(["purchased", "restored", "already-pro"]);

export function createProGate({
  isPro,
  presentPaywall,
  refresh,
}: {
  /** What the app knows about Pro right now (server or store). */
  isPro: () => boolean;
  presentPaywall: (feature: string) => Promise<PaywallOutcome>;
  /** Makes the API and the cached User catch up with a purchase or restore. */
  refresh: () => Promise<void>;
}) {
  let open: Promise<boolean> | null = null;

  /** Shows the paywall (one at a time); resolves true once the User has Pro. */
  function unlock(feature: string): Promise<boolean> {
    open ??= (async () => {
      const outcome = await presentPaywall(feature);
      if (!UNLOCKING.has(outcome)) return false;
      // The store already granted Pro; a failed refresh only delays the server, the webhook follows.
      await refresh().catch(() => undefined);
      return true;
    })().finally(() => {
      open = null;
    });
    return open;
  }

  /** Resolves true when the User may use the Pro `feature`, showing the paywall if needed. */
  async function requirePro(feature: string): Promise<boolean> {
    return isPro() || unlock(feature);
  }

  return { requirePro, unlock };
}

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * Wraps the API fetch: when a Pro feature answers 403 `pro_required`, shows the paywall and,
 * once the User has Pro, sends the same call once more. The guard rejects before the route
 * runs, so repeating the call is safe.
 */
export function paywallOnProRequired(
  fetch: Fetch,
  unlock: (feature: string) => Promise<boolean>,
): Fetch {
  return async (input, init) => {
    const res = await fetch(input, init);
    const feature = await proRequiredFeature(res);
    if (feature === null || !(await unlock(feature))) return res;
    return fetch(input, init);
  };
}

/** The feature of a 403 `pro_required` answer, or null for any other response. */
async function proRequiredFeature(res: Response): Promise<string | null> {
  if (res.status !== 403) return null;
  const body: unknown = await res
    .clone()
    .json()
    .catch(() => null);
  if (typeof body !== "object" || body === null) return null;
  const { error, feature } = body as { error?: unknown; feature?: unknown };
  return error === "pro_required" && typeof feature === "string" ? feature : null;
}
