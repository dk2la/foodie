import Constants from "expo-constants";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, Share, Text } from "react-native";
import { RecipeCardScreen } from "@/components/recipe/card";
import { useCatalogRecipe } from "@/lib/catalog";
import { recipeLinkFrom, recipeLinkShare } from "@/lib/site-links";

/** A Catalog Recipe's card: read-only, with Share link. Favorite and Fork will go in the header. */
export default function CatalogRecipeScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();

  return (
    <RecipeCardScreen
      recipe={useCatalogRecipe(id)}
      headerRight={(recipe) => (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            const url = recipeLinkFrom(Constants.expoConfig?.extra, recipe.id);
            void Share.share(recipeLinkShare(recipe.title, url, Platform.OS));
          }}
        >
          <Text className="text-base text-blue-600">{t("recipeCard.shareLink")}</Text>
        </Pressable>
      )}
    />
  );
}
