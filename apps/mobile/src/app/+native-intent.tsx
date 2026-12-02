import { isShareIntentLink } from "@/lib/share-intent";

/**
 * Links that open the app from outside, before the router sees them. The iOS share extension's
 * link carries no route: the share itself is routed by `useShareIntentImport` (ADR 0056).
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return isShareIntentLink(path) ? "/" : path;
}
