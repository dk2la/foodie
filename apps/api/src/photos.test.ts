import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  InvalidPhotoError,
  PHOTO_SIZES,
  photoUrls,
  r2PhotoStore,
  readPhotoStore,
  resizePhoto,
} from "./photos.js";
import { testJpeg } from "./test/images.js";

describe("resizePhoto", () => {
  it("makes a small and a large WebP that fit their sizes and keep the aspect ratio", async () => {
    const sizes = await resizePhoto(await testJpeg(4000, 3000));

    const small = await sharp(sizes.small).metadata();
    const large = await sharp(sizes.large).metadata();
    expect(small).toMatchObject({ format: "webp", width: PHOTO_SIZES.small, height: 360 });
    expect(large).toMatchObject({ format: "webp", width: PHOTO_SIZES.large, height: 1200 });
  });

  it("never enlarges a small image", async () => {
    const sizes = await resizePhoto(await testJpeg(300, 200));
    expect(await sharp(sizes.large).metadata()).toMatchObject({ width: 300, height: 200 });
  });

  it("turns a photo upright by its EXIF orientation and drops its metadata", async () => {
    // Orientation 6: the camera was turned; the stored pixels are landscape.
    const rotated = await sharp({
      create: { width: 400, height: 200, channels: 3, background: "#c84" },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();

    const { small } = await resizePhoto(rotated);
    const meta = await sharp(small).metadata();
    expect(meta).toMatchObject({ width: 200, height: 400 });
    expect(meta.orientation).toBeUndefined();
    expect(meta.exif).toBeUndefined();
  });

  it("rejects bytes that are not an image", async () => {
    await expect(resizePhoto(new TextEncoder().encode("not an image"))).rejects.toBeInstanceOf(
      InvalidPhotoError,
    );
  });
});

describe("r2PhotoStore", () => {
  const config = {
    accountId: "acc123",
    accessKeyId: "key-id",
    secretAccessKey: "secret",
    bucket: "foodie-photos",
    publicUrl: "https://photos.example.com/",
  };

  function recordingFetch(status = 200) {
    const requests: Request[] = [];
    const fetchImpl = (async (input: Request) => {
      requests.push(input);
      return new Response(null, { status });
    }) as typeof fetch;
    return { requests, fetchImpl };
  }

  it("puts an object through the S3 API with a signature and an immutable cache header", async () => {
    const { requests, fetchImpl } = recordingFetch();
    await r2PhotoStore(config, fetchImpl).put(
      "recipes/r1/p-small.webp",
      new Uint8Array([1, 2]),
      "image/webp",
    );

    const [req] = requests;
    expect(req?.method).toBe("PUT");
    expect(req?.url).toBe(
      "https://acc123.r2.cloudflarestorage.com/foodie-photos/recipes/r1/p-small.webp",
    );
    expect(req?.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=key-id\//);
    expect(req?.headers.get("content-type")).toBe("image/webp");
    expect(req?.headers.get("cache-control")).toContain("immutable");
  });

  it("deletes every key", async () => {
    const { requests, fetchImpl } = recordingFetch(204);
    await r2PhotoStore(config, fetchImpl).delete(["a.webp", "b.webp"]);
    // Deletes run in parallel, so they may arrive in any order.
    const sent = requests.map((r) => [r.method, new URL(r.url).pathname]);
    expect(sent.sort()).toEqual([
      ["DELETE", "/foodie-photos/a.webp"],
      ["DELETE", "/foodie-photos/b.webp"],
    ]);
  });

  it("fails when R2 answers with an error", async () => {
    const { fetchImpl } = recordingFetch(403);
    await expect(r2PhotoStore(config, fetchImpl).delete(["a.webp"])).rejects.toThrow(/403/);
  });

  it("builds public URLs from the public base URL", () => {
    const store = r2PhotoStore(config);
    expect(photoUrls(store, "recipes/r1/p")).toEqual({
      small: "https://photos.example.com/recipes/r1/p-small.webp",
      large: "https://photos.example.com/recipes/r1/p-large.webp",
    });
  });
});

describe("readPhotoStore", () => {
  const env = {
    R2_ACCOUNT_ID: "acc",
    R2_ACCESS_KEY_ID: "id",
    R2_SECRET_ACCESS_KEY: "secret",
    R2_BUCKET: "bucket",
    R2_PUBLIC_URL: "https://photos.example.com",
  };

  it("is configured only when every R2 variable is set", () => {
    expect(readPhotoStore(env)).not.toBeNull();
    expect(readPhotoStore({ ...env, R2_PUBLIC_URL: "" })).toBeNull();
    expect(readPhotoStore({})).toBeNull();
  });
});
