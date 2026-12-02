import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Alert, Pressable, Text, View } from "react-native";
import { Button } from "@/components/form-fields";
import { RecipeForm } from "@/components/recipe-form";
import { RecipePhotoField } from "@/components/recipe-photo-field";
import { recipeToInput } from "@/lib/recipe-form";
import { type PhotoDraft, photoChange, photoDraftOf } from "@/lib/recipe-photo";
import { useDeleteRecipe, useRecipe, useSaveRecipePhoto, useUpdateRecipe } from "@/lib/recipes";

/** Edits a Personal Recipe in the creation form, pre-filled; also where it is deleted. */
export default function EditRecipeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = useRecipe(id);
  const update = useUpdateRecipe(id);
  const remove = useDeleteRecipe(id);
  const savePhoto = useSaveRecipePhoto();
  // Undefined until the user changes the photo: the saved one is shown.
  const [draft, setPhoto] = useState<PhotoDraft | undefined>(undefined);
  const photo = draft === undefined ? photoDraftOf(recipe.data?.photo ?? null) : draft;

  const confirmDelete = () =>
    Alert.alert(t("recipeEdit.deleteTitle"), t("recipeEdit.deleteMessage"), [
      { text: t("recipeEdit.cancel"), style: "cancel" },
      {
        text: t("recipeEdit.deleteConfirm"),
        style: "destructive",
        onPress: () =>
          remove.mutate(undefined, {
            // Back to the list, past the Recipe screen of the deleted Recipe.
            onSuccess: () => router.dismissAll(),
            onError: () => Alert.alert(t("recipeEdit.deleteFailed")),
          }),
      },
    ]);

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t("recipeEdit.title") }} />
      {recipe.isPending ? (
        <View className="flex-1 items-center justify-center bg-white dark:bg-black">
          <ActivityIndicator />
        </View>
      ) : recipe.isError ? (
        <View className="flex-1 items-center justify-center gap-3 bg-white p-6 dark:bg-black">
          <Text className="text-base text-black dark:text-white">{t("recipes.notFound")}</Text>
          <Button variant="secondary" title={t("recipes.retry")} onPress={() => recipe.refetch()} />
        </View>
      ) : (
        <RecipeForm
          initial={recipeToInput(recipe.data)}
          saving={update.isPending || savePhoto.isPending}
          saveFailed={update.isError || savePhoto.isError}
          header={<RecipePhotoField value={photo} onChange={setPhoto} />}
          onSubmit={(input) =>
            update.mutate(input, {
              onSuccess: () =>
                savePhoto.mutate(
                  { id, change: photoChange(recipe.data.photo, photo) },
                  { onSuccess: () => router.back() },
                ),
            })
          }
          footer={
            <Pressable
              accessibilityRole="button"
              disabled={remove.isPending}
              onPress={confirmDelete}
              className="mt-4 items-center rounded-full border border-red-600 px-4 py-3"
            >
              <Text className="text-base font-medium text-red-600">
                {remove.isPending ? t("recipeEdit.deleting") : t("recipeEdit.delete")}
              </Text>
            </Pressable>
          }
        />
      )}
    </>
  );
}
