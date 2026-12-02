import type { Recipe } from "@foodie/shared";
import { Image } from "expo-image";
import { Link, Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { Button } from "@/components/form-fields";
import { RecipeHeader } from "@/components/recipe/header";
import { RecipeIngredients } from "@/components/recipe/ingredients";
import { RecipeNutrition } from "@/components/recipe/nutrition";
import { RecipeSource } from "@/components/recipe/source";
import { RecipeSteps } from "@/components/recipe/steps";
import { TranslateRecipe } from "@/components/recipe/translate";
import { nutritionOf } from "@/lib/recipe-card";
import { useRecipe } from "@/lib/recipes";

/** The recipe card. Its sections live in components/recipe/. */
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
        <RecipeCard recipe={recipe.data} />
      )}
    </>
  );
}

function RecipeCard({ recipe }: { recipe: Recipe }) {
  const { t } = useTranslation();
  const router = useRouter();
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
      <RecipeIngredients
        recipe={recipe}
        servings={servings}
        onServingsChange={setServings}
        excluded={nutrition.excluded}
      />
      {recipe.steps.length ? (
        <Button
          title={t("cookingMode.start")}
          onPress={() =>
            router.push({
              pathname: "/recipes/cook/[id]",
              params: { id: recipe.id, servings: String(servings) },
            })
          }
        />
      ) : null}
      <RecipeNutrition
        recipe={recipe}
        perServing={nutrition.perServing}
        excluded={nutrition.excluded}
      />
      <RecipeSteps recipe={recipe} servings={servings} />
      <RecipeSource source={recipe.source} />
      <TranslateRecipe recipeId={recipe.id} />
    </ScrollView>
  );
}
