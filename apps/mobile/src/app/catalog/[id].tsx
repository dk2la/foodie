import { useLocalSearchParams } from "expo-router";
import { RecipeCardScreen } from "@/components/recipe/card";
import { useCatalogRecipe } from "@/lib/catalog";

/** A Catalog Recipe's card: read-only. Favorite and Fork will go in the header. */
export default function CatalogRecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RecipeCardScreen recipe={useCatalogRecipe(id)} />;
}
