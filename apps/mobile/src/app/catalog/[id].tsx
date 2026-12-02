import { useLocalSearchParams, useRouter } from "expo-router";
import { RecipeCardScreen } from "@/components/recipe/card";
import { ForkButton } from "@/components/recipe/fork-button";
import { useCatalogRecipe } from "@/lib/catalog";
import { addToPlanHref } from "@/lib/meal-plan";

/** A Catalog Recipe's card: read-only, can be added to the Meal Plan; editing it makes a Fork. */
export default function CatalogRecipeScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RecipeCardScreen
      recipe={useCatalogRecipe(id)}
      headerRight={() => <ForkButton catalogRecipeId={id} />}
      onAddToPlan={(r) => router.push(addToPlanHref({ ...r, isCatalog: true }))}
    />
  );
}
