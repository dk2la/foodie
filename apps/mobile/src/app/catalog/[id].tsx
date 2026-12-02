import { useLocalSearchParams } from "expo-router";
import { FavoriteButton } from "@/components/favorite-button";
import { RecipeCardScreen } from "@/components/recipe/card";
import { useCatalogRecipe } from "@/lib/catalog";

/** A Catalog Recipe's card: read-only, with Favorite in the header. */
export default function CatalogRecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RecipeCardScreen
      recipe={useCatalogRecipe(id)}
      headerRight={(recipe) => <FavoriteButton recipe={recipe} />}
    />
  );
}
