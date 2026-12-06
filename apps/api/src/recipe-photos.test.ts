import type { Recipe, RecipeInput } from "@foodie/shared";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";
import { testJpeg } from "./test/images.js";

const api = createTestApi();
const withoutPhotos = createTestApi({ withPhotos: false });

const toast: RecipeInput = {
  title: "Toast",
  servings: 1,
  ingredientGroups: [{ name: null, ingredients: [{ key: "bread", name: "Bread" }] }],
  steps: [{ text: "Toast the bread.", ingredientKeys: ["bread"] }],
};

async function createRecipe(token: string, client = api): Promise<Recipe> {
  const res = await client.clientFor(token).recipes.$post({ json: toast });
  if (res.status !== 201) throw new Error(`create failed: ${res.status}`);
  return res.json();
}

function uploadPhoto(token: string, recipeId: string, bytes: Uint8Array, app = api.app) {
  const form = new FormData();
  form.append("photo", new File([bytes], "photo.jpg", { type: "image/jpeg" }));
  return app.request(`/recipes/${recipeId}/photo`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
}

function removePhoto(token: string, recipeId: string) {
  return api.app.request(`/recipes/${recipeId}/photo`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

/** The object keys stored for a Recipe. */
function storedFor(recipeId: string): string[] {
  return [...api.photos.objects.keys()].filter((key) => key.includes(recipeId)).sort();
}

describe.skipIf(!testDatabaseUrl)("Recipe photos (real Postgres, in-memory store)", () => {
  it("stores a small and a large WebP and shows them on the Recipe and in the list", async () => {
    const token = await api.signInAsGuest();
    const created = await createRecipe(token);
    expect(created.photo).toBeNull();

    const res = await uploadPhoto(token, created.id, await testJpeg(3000, 2000));
    expect(res.status).toBe(200);
    const recipe = (await res.json()) as Recipe;
    if (!recipe.photo) throw new Error("no photo");

    const small = api.photos.get(recipe.photo.small);
    const large = api.photos.get(recipe.photo.large);
    expect(small?.contentType).toBe("image/webp");
    expect(await sharp(small?.body).metadata()).toMatchObject({ width: 480, height: 320 });
    expect(await sharp(large?.body).metadata()).toMatchObject({ width: 1600 });

    const read = await api.clientFor(token).recipes[":id"].$get({ param: { id: created.id } });
    expect(await read.json()).toEqual(recipe);
    const list = await (await api.clientFor(token).recipes.$get()).json();
    expect(list.recipes[0]?.photo).toEqual(recipe.photo);
  });

  it("replacing a photo deletes the old files", async () => {
    const token = await api.signInAsGuest();
    const { id } = await createRecipe(token);
    const first = (await (await uploadPhoto(token, id, await testJpeg(800, 600))).json()) as Recipe;
    const second = (await (
      await uploadPhoto(token, id, await testJpeg(600, 800))
    ).json()) as Recipe;

    expect(second.photo?.small).not.toBe(first.photo?.small);
    expect(storedFor(id)).toHaveLength(2);
    expect(api.photos.get(second.photo?.small ?? "")).toBeDefined();
    expect(api.photos.get(first.photo?.small ?? "")).toBeUndefined();
  });

  it("deleting a photo removes its files", async () => {
    const token = await api.signInAsGuest();
    const { id } = await createRecipe(token);
    await uploadPhoto(token, id, await testJpeg(800, 600));

    const res = await removePhoto(token, id);
    expect(res.status).toBe(200);
    expect(((await res.json()) as Recipe).photo).toBeNull();
    expect(storedFor(id)).toEqual([]);
  });

  it("deleting a Recipe removes its photo files", async () => {
    const token = await api.signInAsGuest();
    const { id } = await createRecipe(token);
    await uploadPhoto(token, id, await testJpeg(800, 600));
    expect(storedFor(id)).toHaveLength(2);

    await api.clientFor(token).recipes[":id"].$delete({ param: { id } });
    expect(storedFor(id)).toEqual([]);
  });

  it("editing a Recipe keeps its photo", async () => {
    const token = await api.signInAsGuest();
    const { id } = await createRecipe(token);
    const withPhoto = (await (
      await uploadPhoto(token, id, await testJpeg(800, 600))
    ).json()) as Recipe;

    const res = await api
      .clientFor(token)
      .recipes[":id"].$put({ param: { id }, json: { ...toast, title: "Better toast" } });
    expect(((await res.json()) as Recipe).photo).toEqual(withPhoto.photo);
  });

  it("deleting the account removes the photo files", async () => {
    const token = await api.signInAsGuest();
    const { id } = await createRecipe(token);
    await uploadPhoto(token, id, await testJpeg(800, 600));

    expect((await api.clientFor(token).me.$delete()).status).toBe(200);
    expect(storedFor(id)).toEqual([]);
  });

  it("switching from a Guest to an existing User removes the Guest's photo files", async () => {
    const identity = {
      provider: "apple",
      idToken: { token: api.fakeIdToken({ sub: `photos-${Date.now()}`, email: "a@example.com" }) },
    };
    await api.authPost("/link-social", { token: await api.signInAsGuest(), body: identity });
    const guest = await api.signInAsGuest();
    const { id } = await createRecipe(guest);
    await uploadPhoto(guest, id, await testJpeg(800, 600));
    expect(storedFor(id)).toHaveLength(2);

    const signIn = await api.authPost("/sign-in/social", { token: guest, body: identity });

    expect(signIn.status).toBe(200);
    expect(storedFor(id)).toEqual([]);
  });

  it("rejects a file that is not an image and stores nothing", async () => {
    const token = await api.signInAsGuest();
    const { id } = await createRecipe(token);
    const res = await uploadPhoto(token, id, new TextEncoder().encode("hello"));
    expect(res.status).toBe(400);
    expect(storedFor(id)).toEqual([]);
  });

  it("rejects an upload without a photo field", async () => {
    const token = await api.signInAsGuest();
    const { id } = await createRecipe(token);
    const res = await api.app.request(`/recipes/${id}/photo`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}` },
      body: new FormData(),
    });
    expect(res.status).toBe(400);
  });

  it("answers 404 for another Household's Recipe or a bad id and stores nothing", async () => {
    const owner = await api.signInAsGuest();
    const stranger = await api.signInAsGuest();
    const { id } = await createRecipe(owner);
    const photo = await testJpeg(100, 100);

    expect((await uploadPhoto(stranger, id, photo)).status).toBe(404);
    expect((await removePhoto(stranger, id)).status).toBe(404);
    expect((await uploadPhoto(owner, "nope", photo)).status).toBe(404);
    expect(storedFor(id)).toEqual([]);
  });

  it("requires a session", async () => {
    const res = await api.app.request("/recipes/00000000-0000-4000-8000-000000000000/photo", {
      method: "PUT",
    });
    expect(res.status).toBe(401);
  });

  it("answers 503 when no photo store is configured", async () => {
    const token = await withoutPhotos.signInAsGuest();
    const { id } = await createRecipe(token, withoutPhotos);
    const res = await uploadPhoto(token, id, await testJpeg(100, 100), withoutPhotos.app);
    expect(res.status).toBe(503);
  });
});
