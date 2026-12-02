import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PAGES, SITE } from "./config.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

type Page = (typeof PAGES)[number];

/**
 * Builds the static site into `outDir`: every page body from `pages/` wrapped in the layout,
 * plus `public/` copied as is (styles, Cloudflare `_headers`, `.well-known/`).
 * Cloudflare Pages serves `privacy.html` at `/privacy`.
 */
export function buildSite(outDir: string): void {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  cpSync(join(ROOT, "public"), outDir, {
    recursive: true,
    filter: (src) => basename(src) !== ".gitkeep",
  });
  for (const page of PAGES) {
    const body = readFileSync(join(ROOT, "pages", `${page.slug}.html`), "utf8");
    writeFileSync(join(outDir, `${page.slug}.html`), renderPage(page, body));
  }
}

export function renderPage(page: Page, body: string): string {
  const nav = PAGES.filter((p) => p.nav)
    .map((p) => `<a href="/${p.slug}"${p === page ? ' aria-current="page"' : ""}>${p.title}</a>`)
    .join("\n        ");
  const draft = page.draft
    ? `<p class="draft" role="note"><strong>Draft.</strong> This text has not been reviewed yet and is not final.</p>\n      `
    : "";
  const title = page.slug === "index" ? "{{appName}}" : `${page.title} · {{appName}}`;
  return fill(`<!doctype html>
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
`);
}

/** Replaces `{{name}}` with `SITE[name]`; an unknown name is a build error, not a broken page. */
function fill(html: string): string {
  return html.replace(/{{\s*(\w+)\s*}}/g, (_, name: string) => {
    if (!Object.hasOwn(SITE, name)) throw new Error(`Unknown placeholder {{${name}}}`);
    return SITE[name as keyof typeof SITE];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildSite(join(ROOT, "dist"));
}
