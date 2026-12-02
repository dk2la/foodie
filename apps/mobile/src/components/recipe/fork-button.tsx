import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, Text } from "react-native";

/**
 * "Edit" on a Catalog Recipe: opens the edit form pre-filled from it. The Fork is made only
 * when the form is saved (ADR 0050).
 */
export function ForkButton({ catalogRecipeId }: { catalogRecipeId: string }) {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <Pressable
      accessibilityRole="button"
      testID="recipe-edit"
      onPress={() =>
        router.push({ pathname: "/catalog/fork/[id]", params: { id: catalogRecipeId } })
      }
    >
      <Text className="text-base text-blue-600">{t("recipeEdit.edit")}</Text>
    </Pressable>
  );
}
