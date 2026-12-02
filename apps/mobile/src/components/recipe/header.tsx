import type { Recipe } from "@foodie/shared";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

/** Top of the recipe card: photo, title, description, times, difficulty, cuisine and tags. */
export function RecipeHeader({ recipe }: { recipe: Recipe }) {
  const { t } = useTranslation();
  const times = (
    [
      ["prep", recipe.prepMinutes],
      ["cook", recipe.cookMinutes],
      ["total", recipe.totalMinutes],
    ] as const
  ).filter(([, minutes]) => minutes !== null);
  const facts = [
    ...times.map(
      ([kind, minutes]) => `${t(`recipes.${kind}`)} ${t("recipes.minutes", { count: minutes })}`,
    ),
    recipe.difficulty ? t(`recipes.difficulty.${recipe.difficulty}`) : null,
    recipe.cuisine,
  ].filter(Boolean);

  return (
    <View className="gap-3">
      {/* The card shows the photo above the header; without one the placeholder keeps its shape. */}
      {recipe.photo ? null : (
        <View className="aspect-[4/3] items-center justify-center rounded-2xl bg-neutral-100 dark:bg-neutral-900">
          <Text className="text-sm text-neutral-400">{t("recipeCard.noPhoto")}</Text>
        </View>
      )}
      <Text className="text-3xl font-semibold text-black dark:text-white">{recipe.title}</Text>
      {recipe.description ? (
        <Text className="text-base text-neutral-700 dark:text-neutral-300">
          {recipe.description}
        </Text>
      ) : null}
      {facts.length ? <Text className="text-sm text-neutral-500">{facts.join(" · ")}</Text> : null}
      {recipe.tags.length ? (
        <View className="flex-row flex-wrap gap-2">
          {recipe.tags.map((tag) => (
            <Text
              key={tag}
              className="rounded-full bg-neutral-100 px-3 py-1 text-sm text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
            >
              {`#${tag}`}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}
