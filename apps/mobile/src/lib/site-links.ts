/** Pages of `apps/site` the app links to from Profile. */
export interface SiteLinks {
  privacy: string;
  terms: string;
  support: string;
}

/** Reads the site URL that `app.config.ts` puts into `extra` at build time. */
export function siteLinksFrom(extra: Record<string, unknown> | undefined): SiteLinks {
  const base = siteUrlFrom(extra);
  return { privacy: `${base}/privacy`, terms: `${base}/terms`, support: `${base}/support` };
}

/**
 * The Recipe Link of a Catalog Recipe (ADR 0031): opens its card in the app when installed
 * (`app/r/[id].tsx`), else a page on the site with the title and store links.
 */
export function recipeLinkFrom(extra: Record<string, unknown> | undefined, id: string): string {
  return `${siteUrlFrom(extra)}/r/${encodeURIComponent(id)}`;
}

/**
 * What the share sheet gets for a Recipe Link. iOS shares `url` as a link and `message` as
 * text beside it; Android has only `message`.
 */
export function recipeLinkShare(
  title: string,
  url: string,
  os: string,
): { message: string; url?: string } {
  return os === "ios" ? { message: title, url } : { message: `${title}\n${url}` };
}

function siteUrlFrom(extra: Record<string, unknown> | undefined): string {
  const siteUrl = extra?.siteUrl;
  if (typeof siteUrl !== "string" || siteUrl === "") {
    throw new Error("Build config has no `extra.siteUrl`");
  }
  return siteUrl.replace(/\/+$/, "");
}
