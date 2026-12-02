import type { Recipe } from "@foodie/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Stack } from "expo-router";
import { type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { Button } from "@/components/form-fields";
import { RecipeHeader } from "@/components/recipe/header";
import { RecipeIngredients } from "@/components/recipe/ingredients";
import { RecipeNutrition } from "@/components/recipe/nutrition";
import { RecipeSource } from "@/components/recipe/source";
import { RecipeSteps } from "@/components/recipe/steps";
import { nutritionOf } from "@/lib/recipe-card";

type CardActions = {
  /** Header actions the Recipe allows (Edit for a Personal Recipe). */
  headerRight?: (recipe: Recipe) => ReactNode;
  /** Starts Cooking Mode at the Servings shown; no button without it. */
  onCook?: (servings: number) => void;
  /** Opens "Add to Meal Plan" for the Recipe; no button without it. */
  onAddToPlan?: (recipe: Recipe) => void;
  /** Shown at the bottom of the card. */
  footer?: ReactNode;
};

/**
 * A screen showing the recipe card for any Recipe, Personal or Catalog; each passes the
 * actions it allows.
 */
export function RecipeCardScreen({
  recipe,
  headerRight,
  ...actions
}: CardActions & { recipe: UseQueryResult<Recipe> }) {
  const { t } = useTranslation();
  const data = recipe.data;

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: data?.title ?? "",
          headerRight: () => (data && headerRight ? headerRight(data) : null),
        }}
      />
      {recipe.isPending ? (
        <View className="flex-1 items-center justify-center bg-white dark:bg-black">
          <ActivityIndicator />
        </View>
      ) : recipe.isError || !data ? (
        <View className="flex-1 items-center justify-center gap-3 bg-white p-6 dark:bg-black">
          <Text className="text-base text-black dark:text-white">{t("recipes.notFound")}</Text>
          <Button variant="secondary" title={t("recipes.retry")} onPress={() => recipe.refetch()} />
        </View>
      ) : (
        <RecipeCard recipe={data} {...actions} />
      )}
    </>
  );
}

/** The recipe card. Its sections live in components/recipe/. */
function RecipeCard({
  recipe,
  onCook,
  onAddToPlan,
  footer,
}: Omit<CardActions, "headerRight"> & { recipe: Recipe }) {
  const { t } = useTranslation();
  // Servings shown on the card; starts at the Recipe's own and is not saved.
  const [servings, setServings] = useState(recipe.servings);
  const nutrition = useMemo(() => nutritionOf(recipe), [recipe]);

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="gap-8 p-4 pb-16"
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
      <RecipeHeader recipe={recipe} />
      {onAddToPlan ? (
        <Button
          variant="secondary"
          testID="recipe-add-to-plan"
          title={t("plan.addToPlan")}
          onPress={() => onAddToPlan(recipe)}
        />
      ) : null}
      <RecipeIngredients
        recipe={recipe}
        servings={servings}
        onServingsChange={setServings}
        excluded={nutrition.excluded}
      />
      {onCook && recipe.steps.length ? (
        <Button
          testID="recipe-cook"
          title={t("cookingMode.start")}
          onPress={() => onCook(servings)}
        />
      ) : null}
      <RecipeNutrition
        recipe={recipe}
        perServing={nutrition.perServing}
        excluded={nutrition.excluded}
      />
      <RecipeSteps recipe={recipe} servings={servings} />
      <RecipeSource source={recipe.source} />
      {footer}
    </ScrollView>
  );
}
