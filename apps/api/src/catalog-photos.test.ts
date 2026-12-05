import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { CatalogRecipeSeed } from "./catalog.js";
import {
  addCatalogPhotos,
  type CatalogPhotos,
  generatedPhotoSource,
  type PhotoSource,
  readCatalogPhotos,
  stockPhotoSource,
} from "./catalog-photos.js";
import { readCatalogSeed } from "./catalog-seed.js";
import { testJpeg } from "./test/images.js";
import { memoryPhotoStore } from "./test/memory-photo-store.js";

function seed(id: string, title: string): CatalogRecipeSeed {
  return {
    id,
    recipe: {
      title,
      description: `A plate of ${title.toLowerCase()}.`,
      cuisine: "Italian",
      servings: 2,
      ingredientGroups: [{ ingredients: [{ key: "x", name: "X" }] }],
      steps: [{ text: "Cook.", ingredientKeys: ["x"] }],
    },
    translations: {},
  };
}

const PASTA = seed("c47a1000-0000-4000-8000-0000000000a1", "Pasta");
const SOUP = seed("c47a1000-0000-4000-8000-0000000000a2", "Soup");
const SALAD = seed("c47a1000-0000-4000-8000-0000000000a3", "Salad");
const NOW = new Date("2026-12-01T10:00:00Z");

/** A source that "generates" a JPEG for every Recipe and remembers what it was asked for. */
function fakeGenerator() {
  const asked: string[] = [];
  const source: PhotoSource = async (s) => {
    asked.push(s.id);
    return {
      bytes: await testJpeg(2000, 1500),
      origin: { kind: "generated", model: "test/image-model", prompt: `photo of ${s.id}` },
    };
  };
  return { source, asked };
}

describe("addCatalogPhotos", () => {
  it("stores list and card sizes for Recipes without a photo and records their origin", async () => {
    const store = memoryPhotoStore();
    const photos: CatalogPhotos = {};
    const { source } = fakeGenerator();

    const result = await addCatalogPhotos([PASTA, SOUP], photos, { store, source, now: NOW });

    expect(result).toEqual({ added: [PASTA.id, SOUP.id], failed: [] });
    const pasta = photos[PASTA.id];
    expect(pasta).toMatchObject({
      addedAt: NOW.toISOString(),
      origin: { kind: "generated", model: "test/image-model", prompt: `photo of ${PASTA.id}` },
    });
    expect(pasta?.photoKey).toMatch(new RegExp(`^catalog/${PASTA.id}/[0-9a-f]{16}$`));
    const small = store.objects.get(`${pasta?.photoKey}-small.webp`);
    const large = store.objects.get(`${pasta?.photoKey}-large.webp`);
    expect(small?.contentType).toBe("image/webp");
    expect((await sharp(small?.body).metadata()).width).toBe(480);
    expect((await sharp(large?.body).metadata()).width).toBe(1600);
  });

  it("skips Recipes that have a photo, unless asked to redo them", async () => {
    const store = memoryPhotoStore();
    const photos: CatalogPhotos = {};
    const first = fakeGenerator();
    await addCatalogPhotos([PASTA], photos, { store, source: first.source, now: NOW });
    const oldKey = photos[PASTA.id]?.photoKey;

    const again = fakeGenerator();
    await addCatalogPhotos([PASTA, SOUP], photos, { store, source: again.source, now: NOW });
    expect(again.asked).toEqual([SOUP.id]);
    expect(photos[PASTA.id]?.photoKey).toBe(oldKey);

    const redo = fakeGenerator();
    await addCatalogPhotos([PASTA, SOUP], photos, {
      store,
      source: redo.source,
      only: [PASTA.id],
      now: NOW,
    });
    expect(redo.asked).toEqual([PASTA.id]);
  });

  it("stops after `limit` photos and saves after each one", async () => {
    const photos: CatalogPhotos = {};
    const saved: number[] = [];
    const { asked, source } = fakeGenerator();
    await addCatalogPhotos([PASTA, SOUP, SALAD], photos, {
      store: memoryPhotoStore(),
      source,
      limit: 2,
      save: async (p) => {
        saved.push(Object.keys(p).length);
      },
    });
    expect(asked).toEqual([PASTA.id, SOUP.id]);
    expect(saved).toEqual([1, 2]);
  });

  it("goes on after a failed photo and reports it; a Recipe the source has nothing for is skipped", async () => {
    const photos: CatalogPhotos = {};
    const source: PhotoSource = async (s) => {
      if (s.id === PASTA.id) throw new Error("model refused");
      if (s.id === SOUP.id) return null;
      return {
        bytes: await testJpeg(800, 600),
        origin: { kind: "generated", model: "m", prompt: "p" },
      };
    };
    const result = await addCatalogPhotos([PASTA, SOUP, SALAD], photos, {
      store: memoryPhotoStore(),
      source,
    });
    expect(result).toEqual({
      added: [SALAD.id],
      failed: [{ id: PASTA.id, error: "model refused" }],
    });
    expect(Object.keys(photos)).toEqual([SALAD.id]);
  });

  it("rejects a source file that is not an image", async () => {
    const source: PhotoSource = async () => ({
      bytes: new TextEncoder().encode("<html>"),
      origin: { kind: "generated", model: "m", prompt: "p" },
    });
    const result = await addCatalogPhotos([PASTA], {}, { store: memoryPhotoStore(), source });
    expect(result.failed).toEqual([{ id: PASTA.id, error: "not a supported image" }]);
  });
});

describe("stockPhotoSource", () => {
  async function stockDir(licenses: unknown, files: Record<string, Uint8Array>) {
    const dir = await mkdtemp(join(tmpdir(), "stock-"));
    await writeFile(join(dir, "licenses.json"), JSON.stringify(licenses));
    for (const [name, bytes] of Object.entries(files)) await writeFile(join(dir, name), bytes);
    return dir;
  }

  it("takes the file listed for a Recipe with its license, and nothing for unlisted ones", async () => {
    const jpeg = await testJpeg(10, 10);
    const dir = await stockDir(
      {
        [PASTA.id]: {
          file: "pasta.jpg",
          source: "https://stock.example/photo/123",
          license: "Example Stock standard license, invoice 42",
          author: "Jane Doe",
        },
      },
      { "pasta.jpg": jpeg },
    );
    const source = await stockPhotoSource(dir);

    const pasta = await source(PASTA);
    expect(Buffer.from(pasta?.bytes ?? [])).toEqual(jpeg);
    expect(pasta?.origin).toEqual({
      kind: "stock",
      file: "pasta.jpg",
      source: "https://stock.example/photo/123",
      license: "Example Stock standard license, invoice 42",
      author: "Jane Doe",
    });
    expect(await source(SOUP)).toBeNull();
  });

  it("refuses a listing without a license or source", async () => {
    const dir = await stockDir({ [PASTA.id]: { file: "pasta.jpg", source: "x" } }, {});
    await expect(stockPhotoSource(dir)).rejects.toThrow(/license/);
  });

  it("refuses a file outside the folder", async () => {
    const dir = await stockDir(
      { [PASTA.id]: { file: "../secret.jpg", source: "x", license: "y" } },
      {},
    );
    await expect(stockPhotoSource(dir)).rejects.toThrow(/file/);
  });
});

describe("generatedPhotoSource", () => {
  it("asks the image model through OpenRouter for a photo of the dish", async () => {
    const png = await sharp({
      create: { width: 4, height: 3, channels: 3, background: "#fff" },
    })
      .png()
      .toBuffer();
    const requests: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      requests.push({
        url,
        headers: new Headers(init.headers),
        body: JSON.parse(String(init.body)),
      });
      return Response.json({
        choices: [
          {
            message: {
              images: [
                {
                  type: "image_url",
                  image_url: { url: `data:image/png;base64,${png.toString("base64")}` },
                },
              ],
            },
          },
        ],
      });
    }) as typeof fetch;

    const source = generatedPhotoSource({ apiKey: "key", model: "img/model", fetchImpl });
    const photo = await source(PASTA);

    expect(Buffer.from(photo?.bytes ?? [])).toEqual(png);
    expect(photo?.origin.kind).toBe("generated");
    const prompt = photo?.origin.kind === "generated" ? photo.origin.prompt : "";
    expect(prompt).toContain("Pasta");
    expect(prompt).toContain("A plate of pasta.");
    expect(photo?.origin).toMatchObject({ model: "img/model" });

    const [request] = requests;
    expect(request?.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(request?.headers.get("authorization")).toBe("Bearer key");
    expect(request?.body).toMatchObject({
      model: "img/model",
      modalities: ["image", "text"],
      messages: [{ role: "user", content: prompt }],
    });
  });

  it("fails when the model answers without an image", async () => {
    const fetchImpl = (async () =>
      Response.json({ choices: [{ message: { content: "Sorry" } }] })) as unknown as typeof fetch;
    const source = generatedPhotoSource({ apiKey: "key", model: "m", fetchImpl });
    await expect(source(PASTA)).rejects.toThrow(/no image/);
  });

  it("fails on an HTTP error", async () => {
    const fetchImpl = (async () =>
      new Response("nope", { status: 402 })) as unknown as typeof fetch;
    const source = generatedPhotoSource({ apiKey: "key", model: "m", fetchImpl });
    await expect(source(PASTA)).rejects.toThrow(/402/);
  });
});

// The committed manifest: checked in CI so every seeded photo has a known origin (ADR 0009).
const catalogIds = new Set((await readCatalogSeed()).map((s) => s.id));
const committed = await readCatalogPhotos();

describe("Catalog photos manifest", () => {
  it("has photos only for Catalog Recipes, each with a recorded origin", () => {
    for (const [id, photo] of Object.entries(committed)) {
      expect(catalogIds.has(id), id).toBe(true);
      expect(photo.photoKey).toMatch(new RegExp(`^catalog/${id}/[0-9a-f]{16}$`));
      if (photo.origin.kind === "generated") {
        expect(photo.origin.model, id).not.toBe("");
        expect(photo.origin.prompt, id).not.toBe("");
      } else {
        expect(photo.origin.kind, id).toBe("stock");
        expect(photo.origin.license, id).not.toBe("");
        expect(photo.origin.source, id).not.toBe("");
      }
    }
  });
});
