import type { PhotoStore } from "../photos.js";

export const MEMORY_PHOTO_URL = "https://photos.test";

/** In-memory stand-in for R2; `objects` shows what is stored. */
export function memoryPhotoStore() {
  const objects = new Map<string, { body: Uint8Array; contentType: string }>();
  const store: PhotoStore = {
    put: async (key, body, contentType) => {
      objects.set(key, { body, contentType });
    },
    delete: async (keys) => {
      for (const key of keys) objects.delete(key);
    },
    url: (key) => `${MEMORY_PHOTO_URL}/${key}`,
  };
  return Object.assign(store, {
    objects,
    /** The stored object behind a public URL from this store. */
    get: (url: string) => objects.get(url.slice(MEMORY_PHOTO_URL.length + 1)),
  });
}
