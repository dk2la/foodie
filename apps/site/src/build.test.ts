import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildSite, renderPage } from "./build.ts";
import { PAGES } from "./config.ts";

let out: string;
const html = (slug: string) => readFileSync(join(out, `${slug}.html`), "utf8");

beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), "site-"));
  buildSite(out);
});

describe("buildSite", () => {
  it.each(PAGES.map((p) => p.slug))("%s has no unfilled placeholder", (slug) => {
    expect(html(slug)).not.toMatch(/{{|}}/);
  });

  it.each(PAGES.map((p) => p.slug))("%s links only to pages and files that exist", (slug) => {
    const links = [...html(slug).matchAll(/(?:href|src)="(\/[^"#?]*)/g)].map((m) => m[1] ?? "");
    for (const link of links) {
      const path = link === "/" ? "index.html" : link.slice(1);
      const exists = existsSync(join(out, path)) || existsSync(join(out, `${path}.html`));
      expect(exists, `${slug} → ${link}`).toBe(true);
    }
  });

  it("marks the legal pages as drafts", () => {
    for (const slug of ["privacy", "terms", "delete-account"]) {
      expect(html(slug)).toContain('class="draft"');
    }
  });

  it("keeps the .well-known folder for universal links without the placeholder file", () => {
    expect(existsSync(join(out, ".well-known"))).toBe(true);
    expect(existsSync(join(out, ".well-known", ".gitkeep"))).toBe(false);
  });

  it("covers health data and AI processing in the privacy policy", () => {
    const privacy = html("privacy");
    expect(privacy).toContain("special category");
    expect(privacy).toContain("explicit consent");
    expect(privacy).toContain("OpenRouter");
  });

  it("offers a deletion request that works without the app", () => {
    expect(html("delete-account")).toMatch(/href="mailto:[^"]+\?subject=/);
  });
});

describe("renderPage", () => {
  it("fails on an unknown placeholder", () => {
    const page = PAGES[0];
    expect(() => renderPage(page, "{{nope}}")).toThrow("Unknown placeholder {{nope}}");
  });
});
