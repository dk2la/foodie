import type { RecipePhoto } from "@foodie/shared";
import { AwsClient } from "aws4fetch";
import sharp from "sharp";

/**
 * Where Recipe photos are stored (Cloudflare R2 in production, ADR 0026). Objects are
 * immutable: a new photo gets a new key, so they are cached forever by URL.
 */
export interface PhotoStore {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** Deleting a key that does not exist is not an error. */
  delete(keys: string[]): Promise<void>;
  /** The object's public URL. */
  url(key: string): string;
}

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** Public base URL of the bucket: its custom domain or r2.dev URL. */
  publicUrl: string;
};

/** R2 through its S3-compatible API. */
export function r2PhotoStore(config: R2Config, fetchImpl: typeof fetch = fetch): PhotoStore {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: "auto",
  });
  const endpoint = `https://${config.accountId}.r2.cloudflarestorage.com/${config.bucket}`;
  const publicUrl = config.publicUrl.replace(/\/+$/, "");

  async function send(key: string, init: RequestInit): Promise<void> {
    const signed = await client.sign(`${endpoint}/${key}`, init);
    const res = await fetchImpl(signed);
    if (!res.ok) throw new Error(`R2 ${init.method} ${key} failed with HTTP ${res.status}`);
  }

  return {
    put: (key, body, contentType) =>
      send(key, {
        method: "PUT",
        body,
        headers: { "content-type": contentType, "cache-control": IMMUTABLE },
      }),
    delete: async (keys) => {
      await Promise.all(keys.map((key) => send(key, { method: "DELETE" })));
    },
    url: (key) => `${publicUrl}/${key}`,
  };
}

const IMMUTABLE = "public, max-age=31536000, immutable";

/** The R2 store when every R2_* variable is set; null turns photo uploads off (503). */
export function readPhotoStore(env: Record<string, string | undefined>): PhotoStore | null {
  const config = {
    accountId: env.R2_ACCOUNT_ID,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    bucket: env.R2_BUCKET,
    publicUrl: env.R2_PUBLIC_URL,
  };
  if (!Object.values(config).every(Boolean)) return null;
  return r2PhotoStore(config as R2Config);
}

/** Longest side in pixels of each stored size. Photos are never enlarged. */
export const PHOTO_SIZES = { small: 480, large: 1600 } as const;

/** Uploads larger than this are rejected before they are decoded. */
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

export class InvalidPhotoError extends Error {}

// Lower memory on a small Cloud Run instance; photos are resized once, never re-read.
sharp.cache(false);

/**
 * The stored sizes of an uploaded image as WebP, turned upright by its EXIF orientation
 * and stripped of metadata (location included). Throws InvalidPhotoError for non-images.
 */
export async function resizePhoto(
  bytes: Uint8Array,
): Promise<Record<keyof typeof PHOTO_SIZES, Uint8Array>> {
  try {
    // One after the other: a decoded camera photo takes ~150 MB and the instance has 512 MB.
    const large = await toWebp(bytes, PHOTO_SIZES.large);
    const small = await toWebp(large, PHOTO_SIZES.small);
    return { small, large };
  } catch (error) {
    throw new InvalidPhotoError("not a supported image", { cause: error });
  }
}

function toWebp(bytes: Uint8Array, size: number): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: 100_000_000 })
    .rotate()
    .resize(size, size, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
}

/** The object key of one size of the photo stored under `photoKey`. */
export function photoObjectKey(photoKey: string, size: keyof typeof PHOTO_SIZES): string {
  return `${photoKey}-${size}.webp`;
}

/** Every object stored for the photo. */
export function photoObjectKeys(photoKey: string): string[] {
  return [photoObjectKey(photoKey, "small"), photoObjectKey(photoKey, "large")];
}

/** The photo's public URLs; null without a photo or without a configured store. */
export function photoUrls(photos: PhotoStore | null, photoKey: string | null): RecipePhoto | null {
  if (!photos || !photoKey) return null;
  return {
    small: photos.url(photoObjectKey(photoKey, "small")),
    large: photos.url(photoObjectKey(photoKey, "large")),
  };
}

/** Resizes and stores a photo for the Recipe under a new key and returns that key. */
export async function storePhoto(
  photos: PhotoStore,
  recipeId: string,
  bytes: Uint8Array,
): Promise<string> {
  const sizes = await resizePhoto(bytes);
  const photoKey = `recipes/${recipeId}/${crypto.randomUUID()}`;
  await Promise.all([
    photos.put(photoObjectKey(photoKey, "small"), sizes.small, "image/webp"),
    photos.put(photoObjectKey(photoKey, "large"), sizes.large, "image/webp"),
  ]);
  return photoKey;
}
