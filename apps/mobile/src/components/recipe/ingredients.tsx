import type { NutritionExclusionReason, Recipe } from "@foodie/shared";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import {
  clampServings,
  exclusionKey,
  formatAmount,
  type Ingredient,
  ingredientName,
  ingredientsFor,
} from "@/lib/recipe-card";

/**
 * Ingredients per Ingredient Group with a Servings control. Quantities are rescaled on the
 * device, so this works offline. Ingredients left out of Nutrition are marked.
 */
export function RecipeIngredients({
  recipe,
  servings,
  onServingsChange,
  excluded,
}: {
  recipe: Recipe;
  servings: number;
  onServingsChange: (servings: number) => void;
  excluded: Map<string, NutritionExclusionReason>;
}) {
  const { t } = useTranslation();
  const groups = ingredientsFor(recipe, servings);

  return (
    <View className="gap-4">
      <View className="flex-row items-center justify-between">
        <Text className="text-xl font-semibold text-black dark:text-white">
          {t("recipes.ingredients")}
        </Text>
        <ServingsControl value={servings} onChange={onServingsChange} />
      </View>
      {groups.map((group) => (
        <View key={group.id} className="gap-2">
          {group.name ? (
            <Text className="text-base font-medium text-neutral-500">{group.name}</Text>
          ) : null}
          {group.ingredients.map((ingredient) => (
            <IngredientLine
              key={ingredient.id}
              ingredient={ingredient}
              excludedBecause={excluded.get(ingredient.id)}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function IngredientLine({
  ingredient,
  excludedBecause,
}: {
  ingredient: Ingredient;
  excludedBecause: NutritionExclusionReason | undefined;
}) {
  const { t, i18n } = useTranslation();
  const { quantity, note } = ingredient;
  return (
    <View className="flex-row gap-3">
      <Text className="w-20 text-right text-base font-medium text-black dark:text-white">
        {quantity
          ? `${formatAmount(quantity.amount, i18n.language)} ${t(`units.${quantity.unit}`)}`
          : ""}
      </Text>
      <View className="flex-1">
        <Text className="text-base text-black dark:text-white">
          {ingredientName(ingredient)}
          {note ? <Text className="text-neutral-500">{`, ${note}`}</Text> : null}
        </Text>
        {excludedBecause ? (
          <Text className="text-xs text-amber-600 dark:text-amber-500">
            {`* ${t(exclusionKey(excludedBecause))}`}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function ServingsControl({
  value,
  onChange,
}: {
  value: number;
  onChange: (servings: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <View className="flex-row items-center gap-3" accessibilityLabel={t("recipeCard.servings")}>
      <StepButton
        label="−"
        accessibilityLabel={t("recipeCard.fewerServings")}
        disabled={value <= clampServings(0)}
        onPress={() => onChange(clampServings(value - 1))}
      />
      <Text className="min-w-16 text-center text-base text-black dark:text-white">
        {t("recipes.servings", { count: value })}
      </Text>
      <StepButton
        label="+"
        accessibilityLabel={t("recipeCard.moreServings")}
        disabled={value >= clampServings(Number.POSITIVE_INFINITY)}
        onPress={() => onChange(clampServings(value + 1))}
      />
    </View>
  );
}

function StepButton({
  label,
  accessibilityLabel,
  disabled,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      className={`h-9 w-9 items-center justify-center rounded-full border border-neutral-300 dark:border-neutral-700 ${
        disabled ? "opacity-40" : ""
      }`}
    >
      <Text className="text-lg text-black dark:text-white">{label}</Text>
    </Pressable>
  );
}
