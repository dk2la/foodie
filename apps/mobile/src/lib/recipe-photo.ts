import type { RecipePhoto } from "@foodie/shared";

/**
 * The photo in the Recipe form: the saved one (`picked: false`), a file just picked from the
 * camera or library (`picked: true`), or none. It is applied when the Recipe is saved.
 */
export type PhotoDraft = { uri: string; mimeType: string | null; picked: boolean } | null;

export function photoDraftOf(photo: RecipePhoto | null): PhotoDraft {
  return photo ? { uri: photo.large, mimeType: null, picked: false } : null;
}

export type PhotoChange =
  | { kind: "none" }
  | { kind: "upload"; uri: string; mimeType: string | null }
  | { kind: "remove" };

/** What saving the form must do to the Recipe's stored photo. */
export function photoChange(saved: RecipePhoto | null, draft: PhotoDraft): PhotoChange {
  if (draft?.picked) return { kind: "upload", uri: draft.uri, mimeType: draft.mimeType };
  if (!draft && saved) return { kind: "remove" };
  return { kind: "none" };
}

/** The React Native FormData part for a local image file. */
export function photoPart(uri: string, mimeType: string | null) {
  const type = mimeType ?? "image/jpeg";
  const extension = type.split("/")[1] ?? "jpg";
  return { uri, name: `photo.${extension}`, type };
}
