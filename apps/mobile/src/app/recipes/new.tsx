import { Stack, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { RecipeForm } from "@/components/recipe-form";
import { useCreateRecipe } from "@/lib/recipes";

export default function NewRecipeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const create = useCreateRecipe();

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t("recipeForm.title") }} />
      <RecipeForm
        saving={create.isPending}
        saveFailed={create.isError}
        onSubmit={(input) =>
          create.mutate(input, {
            onSuccess: (recipe) =>
              router.replace({ pathname: "/recipes/[id]", params: { id: recipe.id } }),
          })
        }
      />
    </>
  );
}
