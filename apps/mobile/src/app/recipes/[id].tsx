import { Link, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";
import { RecipeCardScreen } from "@/components/recipe/card";
import { useRecipe } from "@/lib/recipes";

/** A Personal Recipe's card, with Edit. */
export default function RecipeScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = useRecipe(id);

  return (
    <RecipeCardScreen
      recipe={recipe}
      headerRight={() => (
        <Link href={{ pathname: "/recipes/edit/[id]", params: { id } }}>
          <Text className="text-base text-blue-600">{t("recipeEdit.edit")}</Text>
        </Link>
      )}
    />
  );
}
