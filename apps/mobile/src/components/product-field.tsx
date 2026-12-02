import Ionicons from "@expo/vector-icons/Ionicons";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, TextInput, View } from "react-native";
import { useProductSearch } from "@/lib/recipes";

const DEBOUNCE_MS = 250;

/**
 * Ingredient name with Product autocomplete in the UI language. Typing unlinks the Product;
 * picking a suggestion links it. Text that matches no Product is kept as is (ADR 0005).
 */
export function ProductField({
  name,
  productId,
  invalid,
  onChange,
}: {
  name: string;
  productId: string | null;
  invalid: boolean;
  onChange: (value: { name: string; productId: string | null }) => void;
}) {
  const { t, i18n } = useTranslation();
  const [focused, setFocused] = useState(false);
  const query = useDebounced(name, DEBOUNCE_MS);
  const search = useProductSearch(query, i18n.language);
  const suggestions = focused && productId === null ? (search.data ?? []) : [];

  return (
    <View className="gap-1">
      <TextInput
        className={`rounded-xl border px-3 py-2.5 text-base text-black dark:text-white ${
          invalid ? "border-red-500" : "border-neutral-300 dark:border-neutral-700"
        }`}
        placeholder={t("recipeForm.ingredientPlaceholder")}
        placeholderTextColor="#a3a3a3"
        value={name}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChangeText={(text) => onChange({ name: text, productId: null })}
      />
      {suggestions.length > 0 ? (
        <View className="overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800">
          {suggestions.map((product) => (
            <Pressable
              key={product.id}
              accessibilityRole="button"
              onPress={() => {
                onChange({ name: product.name, productId: product.id });
                setFocused(false);
              }}
              className="border-b border-neutral-100 px-3 py-2.5 dark:border-neutral-900"
            >
              <Text className="text-base text-black dark:text-white">{product.name}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {name.trim() !== "" ? (
        <View className="flex-row items-center gap-1">
          <Ionicons
            name={productId ? "checkmark-circle" : "create-outline"}
            size={14}
            color={productId ? "#16a34a" : "#a3a3a3"}
          />
          <Text className="text-xs text-neutral-500">
            {productId ? t("recipeForm.matched") : t("recipeForm.freeText")}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}
