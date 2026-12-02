import { useLocalSearchParams } from "expo-router";
import { RecipeCardScreen } from "@/components/recipe/card";
import { ForkButton } from "@/components/recipe/fork-button";
import { useCatalogRecipe } from "@/lib/catalog";

/** A Catalog Recipe's card: read-only; editing it makes a Fork. */
export default function CatalogRecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RecipeCardScreen
      recipe={useCatalogRecipe(id)}
      headerRight={() => <ForkButton catalogRecipeId={id} />}
    />
  );
}
