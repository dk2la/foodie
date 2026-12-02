import { recipeToInput } from "@foodie/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Alert, Text, View } from "react-native";
import { Button } from "@/components/form-fields";
import { RecipeForm } from "@/components/recipe-form";
import { RecipePhotoField } from "@/components/recipe-photo-field";
import { useCatalogRecipe, useForkRecipe } from "@/lib/catalog";
import { type PhotoDraft, photoChange } from "@/lib/recipe-photo";
import { useSaveRecipePhoto } from "@/lib/recipes";

/**
 * Edits a Catalog Recipe in the creation form, pre-filled in the UI language. Saving makes a
 * Fork and opens its card; leaving without saving creates nothing (ADR 0050).
 */
export default function ForkRecipeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = useCatalogRecipe(id);
  const fork = useForkRecipe(id);
  const savePhoto = useSaveRecipePhoto();
  // A Fork starts without a photo: the Catalog Recipe's files stay its own.
  const [photo, setPhoto] = useState<PhotoDraft>(null);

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
          saving={fork.isPending || savePhoto.isPending}
          saveFailed={fork.isError}
          header={<RecipePhotoField value={photo} onChange={setPhoto} />}
          onSubmit={(input) =>
            fork.mutate(input, {
              onSuccess: (saved) => {
                // The Fork's card replaces the form: back returns to the Catalog Recipe.
                const open = () =>
                  router.replace({ pathname: "/recipes/[id]", params: { id: saved.id } });
                // The Fork is saved either way; a failed upload can be retried from Edit.
                savePhoto.mutate(
                  { id: saved.id, change: photoChange(null, photo) },
                  {
                    onSuccess: open,
                    onError: () => {
                      Alert.alert(t("recipePhoto.uploadFailed"));
                      open();
                    },
                  },
                );
              },
            })
          }
        />
      )}
    </>
  );
}
