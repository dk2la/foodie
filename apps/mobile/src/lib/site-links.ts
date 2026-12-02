/** Pages of `apps/site` the app links to from Profile. */
export interface SiteLinks {
  privacy: string;
  terms: string;
  support: string;
}

/** Reads the site URL that `app.config.ts` puts into `extra` at build time. */
export function siteLinksFrom(extra: Record<string, unknown> | undefined): SiteLinks {
  const siteUrl = extra?.siteUrl;
  if (typeof siteUrl !== "string" || siteUrl === "") {
    throw new Error("Build config has no `extra.siteUrl`");
  }
  const base = siteUrl.replace(/\/+$/, "");
  return { privacy: `${base}/privacy`, terms: `${base}/terms`, support: `${base}/support` };
}
