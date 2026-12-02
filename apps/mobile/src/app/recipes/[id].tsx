import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";
import { RecipeCardScreen } from "@/components/recipe/card";
import { TranslateRecipe } from "@/components/recipe/translate";
import { addToPlanHref } from "@/lib/meal-plan";
import { useRecipe } from "@/lib/recipes";

/** A Personal Recipe's card, with Edit, Cooking Mode, Add to Meal Plan and Translate. */
export default function RecipeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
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
      onCook={(servings) =>
        router.push({
          pathname: "/recipes/cook/[id]",
          params: { id, servings: String(servings) },
        })
      }
      onAddToPlan={(r) => router.push(addToPlanHref({ ...r, isCatalog: false }))}
      footer={<TranslateRecipe recipeId={id} />}
    />
  );
}
