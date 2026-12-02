import { isShareIntentLink } from "@/lib/share-intent";

/**
 * Links that open the app from outside, before the router sees them. The share extension's
 * link carries no route: the share itself is routed by `useShareIntentImport` (ADR 0053).
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return isShareIntentLink(path) ? "/" : path;
}
