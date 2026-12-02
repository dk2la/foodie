import Ionicons from "@expo/vector-icons/Ionicons";
import type { RecipeSummary } from "@foodie/shared";
import { useTranslation } from "react-i18next";
import { Pressable } from "react-native";
import { useFavorite } from "@/lib/favorites";

/** A heart that marks or unmarks a Catalog Recipe as a Favorite; works offline. */
export function FavoriteButton({
  recipe,
  size = 24,
  className,
}: {
  recipe: RecipeSummary;
  size?: number;
  className?: string;
}) {
  const { t } = useTranslation();
  const { isFavorite, toggle } = useFavorite(recipe);
  return (
    <Pressable
      onPress={toggle}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityState={{ selected: isFavorite }}
      accessibilityLabel={t(isFavorite ? "favorites.remove" : "favorites.add")}
      className={className}
    >
      <Ionicons
        name={isFavorite ? "heart" : "heart-outline"}
        size={size}
        color={isFavorite ? "#ef4444" : "#737373"}
      />
    </Pressable>
  );
}
