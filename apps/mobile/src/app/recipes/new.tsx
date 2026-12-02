import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert } from "react-native";
import { RecipeForm } from "@/components/recipe-form";
import { RecipePhotoField } from "@/components/recipe-photo-field";
import { type PhotoDraft, photoChange } from "@/lib/recipe-photo";
import { useCreateRecipe, useSaveRecipePhoto } from "@/lib/recipes";

export default function NewRecipeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const create = useCreateRecipe();
  const savePhoto = useSaveRecipePhoto();
  const [photo, setPhoto] = useState<PhotoDraft>(null);

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t("recipeForm.title") }} />
      <RecipeForm
        saving={create.isPending || savePhoto.isPending}
        saveFailed={create.isError}
        header={<RecipePhotoField value={photo} onChange={setPhoto} />}
        onSubmit={(input) =>
          create.mutate(input, {
            onSuccess: (recipe) => {
              const open = () =>
                router.replace({ pathname: "/recipes/[id]", params: { id: recipe.id } });
              // The Recipe is saved either way; a failed upload can be retried from Edit.
              savePhoto.mutate(
                { id: recipe.id, change: photoChange(null, photo) },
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
    </>
  );
}
