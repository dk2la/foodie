import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { appLinkIdsFrom, appleAppSiteAssociation, assetLinks } from "./app-links.ts";
import { APP, PAGES, SITE } from "./config.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

type Page = (typeof PAGES)[number];
type Values = Record<string, string>;
type Env = Record<string, string | undefined>;

/**
 * Builds the static site into `outDir`: every page body from `pages/` wrapped in the layout,
 * plus `public/` copied as is (styles, Cloudflare `_redirects`, `.well-known/`) with
 * `_headers` filled in, and the Recipe Link association files when their ids are set.
 * Cloudflare Pages serves `privacy.html` at `/privacy`.
 *
 * `env` (the deploy passes repository variables): `API_URL` for the Recipe Link page's title,
 * `APPLE_TEAM_ID` and `ANDROID_CERT_SHA256` for the association files (see `app-links.ts`).
 */
export function buildSite(outDir: string, env: Env = {}): void {
  const values = templateValues(env);
  const ids = appLinkIdsFrom(env);

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  cpSync(join(ROOT, "public"), outDir, {
    recursive: true,
    filter: (src) => basename(src) !== ".gitkeep",
  });
  const headers = join(outDir, "_headers");
  writeFileSync(headers, fill(readFileSync(headers, "utf8"), values));
  for (const page of PAGES) {
    const body = readFileSync(join(ROOT, "pages", `${page.slug}.html`), "utf8");
    writeFileSync(join(outDir, `${page.slug}.html`), renderPage(page, body, values));
  }

  const wellKnown = join(outDir, ".well-known");
  mkdirSync(wellKnown, { recursive: true });
  if (ids.appleTeamId) {
    const aasa = appleAppSiteAssociation(ids.appleTeamId);
    writeFileSync(join(wellKnown, "apple-app-site-association"), JSON.stringify(aasa, null, 2));
  } else {
    console.warn("APPLE_TEAM_ID is not set: no apple-app-site-association (docs/site.md).");
  }
  if (ids.androidCertFingerprints.length) {
    const links = assetLinks(ids.androidCertFingerprints);
    writeFileSync(join(wellKnown, "assetlinks.json"), JSON.stringify(links, null, 2));
  } else {
    console.warn("ANDROID_CERT_SHA256 is not set: no assetlinks.json (docs/site.md).");
  }
}

/** What `{{name}}` can be: the shared `SITE` values plus build-time ones. */
function templateValues(env: Env): Values {
  const apiUrl = env.API_URL?.trim().replace(/\/+$/, "") ?? "";
  if (apiUrl && !/^https?:\/\/[^/]+/.test(apiUrl)) {
    throw new Error(`API_URL must be an http(s) URL, got "${apiUrl}"`);
  }
  return {
    ...SITE,
    apiUrl,
    // The Recipe Link page asks the API for the title, so the CSP must allow it.
    apiOrigin: apiUrl ? new URL(apiUrl).origin : "",
    appStoreUrl: APP.appStoreUrl,
    playStoreUrl: APP.playStoreUrl,
  };
}

export function renderPage(page: Page, body: string, values: Values = { ...SITE }): string {
  const nav = PAGES.filter((p) => p.nav)
    .map((p) => `<a href="/${p.slug}"${p === page ? ' aria-current="page"' : ""}>${p.title}</a>`)
    .join("\n        ");
  const draft = page.draft
    ? `<p class="draft" role="note"><strong>Draft.</strong> This text has not been reviewed yet and is not final.</p>\n      `
    : "";
  const title = page.slug === "index" ? "{{appName}}" : `${page.title} · {{appName}}`;
  return fill(
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <link rel="stylesheet" href="/style.css" />
  </head>
  <body>
    <header>
      <a class="brand" href="/">{{appName}}</a>
      <nav>
        ${nav}
      </nav>
    </header>
    <main>
      ${draft}${body.trim()}
    </main>
    <footer>
      <p>&copy; {{appName}} · <a href="mailto:{{contactEmail}}">{{contactEmail}}</a></p>
    </footer>
  </body>
</html>
`,
    values,
  );
}

/** Replaces `{{name}}` with `values[name]`; an unknown name is a build error, not a broken page. */
function fill(text: string, values: Values): string {
  return text.replace(/{{\s*(\w+)\s*}}/g, (_, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`Unknown placeholder {{${name}}}`);
    return value;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildSite(join(ROOT, "dist"), process.env);
}
