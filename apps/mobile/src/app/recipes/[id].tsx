import type { Recipe } from "@foodie/shared";
import { Image } from "expo-image";
import { Link, Stack, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { Button } from "@/components/form-fields";
import { RecipeSource } from "@/components/recipe/source";
import { RecipeSteps } from "@/components/recipe/steps";
import { useRecipe } from "@/lib/recipes";

/** Basic Recipe view; the full Recipe screen comes with the recipe card. */
export default function RecipeScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = useRecipe(id);

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: recipe.data?.title ?? "",
          headerRight: () =>
            recipe.data ? (
              <Link href={{ pathname: "/recipes/edit/[id]", params: { id } }}>
                <Text className="text-base text-blue-600">{t("recipeEdit.edit")}</Text>
              </Link>
            ) : null,
        }}
      />
      {recipe.isPending ? (
        <View className="flex-1 items-center justify-center bg-white dark:bg-black">
          <ActivityIndicator />
        </View>
      ) : recipe.isError ? (
        <View className="flex-1 items-center justify-center gap-3 bg-white p-6 dark:bg-black">
          <Text className="text-base text-black dark:text-white">{t("recipes.notFound")}</Text>
          <Button variant="secondary" title={t("recipes.retry")} onPress={() => recipe.refetch()} />
        </View>
      ) : (
        <RecipeView recipe={recipe.data} />
      )}
    </>
  );
}

function RecipeView({ recipe }: { recipe: Recipe }) {
  const { t } = useTranslation();
  const times = (
    [
      ["prep", recipe.prepMinutes],
      ["cook", recipe.cookMinutes],
      ["total", recipe.totalMinutes],
    ] as const
  ).filter(([, minutes]) => minutes !== null);
  const facts = [
    t("recipes.servings", { count: recipe.servings }),
    ...times.map(
      ([kind, minutes]) => `${t(`recipes.${kind}`)} ${t("recipes.minutes", { count: minutes })}`,
    ),
    recipe.difficulty ? t(`recipes.difficulty.${recipe.difficulty}`) : null,
    recipe.cuisine,
  ].filter(Boolean);

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="gap-6 p-4 pb-16"
    >
      {recipe.photo ? (
        <Image
          source={{ uri: recipe.photo.large }}
          placeholder={{ uri: recipe.photo.small }}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={150}
          style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: 16 }}
          accessibilityLabel={recipe.title}
        />
      ) : null}
      <View className="gap-2">
        <Text className="text-3xl font-semibold text-black dark:text-white">{recipe.title}</Text>
        {recipe.description ? (
          <Text className="text-base text-neutral-700 dark:text-neutral-300">
            {recipe.description}
          </Text>
        ) : null}
        <Text className="text-sm text-neutral-500">{facts.join(" · ")}</Text>
        {recipe.tags.length ? (
          <Text className="text-sm text-neutral-500">
            {recipe.tags.map((tag) => `#${tag}`).join(" ")}
          </Text>
        ) : null}
      </View>

      <View className="gap-3">
        <Text className="text-xl font-semibold text-black dark:text-white">
          {t("recipes.ingredients")}
        </Text>
        {recipe.ingredientGroups.map((group) => (
          <View key={group.id} className="gap-1.5">
            {group.name ? (
              <Text className="text-base font-medium text-neutral-500">{group.name}</Text>
            ) : null}
            {group.ingredients.map((i) => (
              <Text key={i.id} className="text-base text-black dark:text-white">
                {i.quantity ? `${i.quantity.amount} ${t(`units.${i.quantity.unit}`)} ` : ""}
                {i.name}
                {i.note ? <Text className="text-neutral-500">{`, ${i.note}`}</Text> : null}
              </Text>
            ))}
          </View>
        ))}
      </View>

      <RecipeSteps recipe={recipe} servings={recipe.servings} />
      <RecipeSource source={recipe.source} />
    </ScrollView>
  );
}
