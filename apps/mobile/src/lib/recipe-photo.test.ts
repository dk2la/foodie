import { describe, expect, it } from "vitest";
import { photoChange, photoDraftOf, photoPart } from "./recipe-photo";

const saved = { small: "https://p/x-small.webp", large: "https://p/x-large.webp" };
const picked = { uri: "file:///tmp/new.jpg", mimeType: "image/jpeg", picked: true };

describe("photoChange", () => {
  it("does nothing when the saved photo is kept or there never was one", () => {
    expect(photoChange(saved, photoDraftOf(saved))).toEqual({ kind: "none" });
    expect(photoChange(null, photoDraftOf(null))).toEqual({ kind: "none" });
  });

  it("uploads a picked photo, new or replacing", () => {
    const upload = { kind: "upload", uri: picked.uri, mimeType: "image/jpeg" };
    expect(photoChange(null, picked)).toEqual(upload);
    expect(photoChange(saved, picked)).toEqual(upload);
  });

  it("removes the saved photo when the form has none", () => {
    expect(photoChange(saved, null)).toEqual({ kind: "remove" });
  });
});

describe("photoPart", () => {
  it("names the file by its type and falls back to JPEG", () => {
    expect(photoPart("file:///a", "image/png")).toEqual({
      uri: "file:///a",
      name: "photo.png",
      type: "image/png",
    });
    expect(photoPart("file:///a", null)).toMatchObject({ name: "photo.jpeg", type: "image/jpeg" });
  });
});
