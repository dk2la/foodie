import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Alert, Pressable, Text } from "react-native";
import { useForkRecipe } from "@/lib/catalog";

/** "Edit" on a Catalog Recipe: creates a Fork and opens it in the edit form. */
export function ForkButton({ catalogRecipeId }: { catalogRecipeId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const fork = useForkRecipe(catalogRecipeId);

  if (fork.isPending) return <ActivityIndicator />;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        fork.mutate(undefined, {
          onSuccess: (recipe) =>
            router.push({ pathname: "/recipes/edit/[id]", params: { id: recipe.id } }),
          onError: () => Alert.alert(t("recipeEdit.forkFailed")),
        })
      }
    >
      <Text className="text-base text-blue-600">{t("recipeEdit.edit")}</Text>
    </Pressable>
  );
}
