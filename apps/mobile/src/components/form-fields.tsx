import { type Quantity, UNITS, type Unit } from "@foodie/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, TextInput, type TextInputProps, View } from "react-native";
import { formatNumber, parseNumber } from "@/lib/recipe-form";

const inputClass = (invalid: boolean) =>
  `rounded-xl border px-3 py-2.5 text-base text-black dark:text-white ${
    invalid ? "border-red-500" : "border-neutral-300 dark:border-neutral-700"
  }`;

export function Label({ children }: { children: string }) {
  return <Text className="text-sm font-medium text-neutral-500">{children}</Text>;
}

export function FieldError({ invalid }: { invalid: boolean }) {
  const { t } = useTranslation();
  if (!invalid) return null;
  return <Text className="text-sm text-red-600">{t("recipeForm.fieldInvalid")}</Text>;
}

type TextFieldProps = Omit<TextInputProps, "value" | "onChangeText" | "onChange"> & {
  label?: string;
  invalid?: boolean;
  value: string | null | undefined;
  /** Blank text becomes null when `nullable`, for optional fields. */
  nullable?: boolean;
  onChange: (value: string | null) => void;
};

export function TextField({
  label,
  invalid = false,
  value,
  nullable,
  onChange,
  ...rest
}: TextFieldProps) {
  return (
    <View className="gap-1">
      {label ? <Label>{label}</Label> : null}
      <TextInput
        className={inputClass(invalid)}
        placeholderTextColor="#a3a3a3"
        value={value ?? ""}
        onChangeText={(text) => onChange(nullable && text.trim() === "" ? null : text)}
        {...rest}
      />
      <FieldError invalid={invalid} />
    </View>
  );
}

/**
 * A number typed as text. Keeps what the user typed ("0." while typing "0.5") and reports
 * the parsed number: null when blank, NaN when not a number (the schema rejects it).
 */
export function NumberField({
  label,
  invalid = false,
  value,
  onChange,
  placeholder,
}: {
  label?: string;
  invalid?: boolean;
  value: number | null | undefined;
  onChange: (value: number | null) => void;
  placeholder?: string;
}) {
  const [text, setText] = useState(formatNumber(value));
  useEffect(() => {
    // Follow outside changes (e.g. a form reset) without clobbering text being typed.
    setText((current) =>
      Object.is(parseNumber(current), value ?? null) ? current : formatNumber(value),
    );
  }, [value]);

  return (
    <View className="flex-1 gap-1">
      {label ? <Label>{label}</Label> : null}
      <TextInput
        className={inputClass(invalid)}
        keyboardType="decimal-pad"
        placeholder={placeholder}
        placeholderTextColor="#a3a3a3"
        value={text}
        onChangeText={(next) => {
          setText(next);
          onChange(parseNumber(next));
        }}
      />
      <FieldError invalid={invalid} />
    </View>
  );
}

/** Amount plus unit; a blank amount means no quantity ("to taste"). */
export function QuantityField({
  value,
  onChange,
  invalid,
}: {
  value: Quantity | null | undefined;
  onChange: (value: Quantity | null) => void;
  invalid: boolean;
}) {
  const { t } = useTranslation();
  const [unit, setUnit] = useState<Unit>(value?.unit ?? "g");

  return (
    <View className="gap-2">
      <NumberField
        placeholder={t("recipeForm.amount")}
        invalid={invalid}
        value={value?.amount}
        onChange={(amount) => onChange(amount === null ? null : { amount, unit })}
      />
      <Chips
        options={UNITS.map((u) => ({ value: u, label: t(`units.${u}`) }))}
        selected={unit}
        onSelect={(next) => {
          setUnit(next);
          if (value) onChange({ ...value, unit: next });
        }}
      />
    </View>
  );
}

export function Chips<T extends string>({
  options,
  selected,
  onSelect,
}: {
  options: { value: T; label: string }[];
  selected: T | readonly T[] | null | undefined;
  onSelect: (value: T) => void;
}) {
  const isSelected = (v: T) =>
    Array.isArray(selected) ? selected.includes(v) : (selected as T | null | undefined) === v;
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map(({ value, label }) => (
        <Pressable
          key={value}
          accessibilityRole="button"
          accessibilityState={{ selected: isSelected(value) }}
          onPress={() => onSelect(value)}
          className={`rounded-full border px-3 py-1.5 ${
            isSelected(value)
              ? "border-black bg-black dark:border-white dark:bg-white"
              : "border-neutral-300 dark:border-neutral-700"
          }`}
        >
          <Text
            className={
              isSelected(value) ? "text-white dark:text-black" : "text-black dark:text-white"
            }
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Button({
  title,
  onPress,
  disabled,
  variant = "primary",
  testID,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "destructive";
  /** Stable id for the Maestro E2E flows (apps/mobile/.maestro). */
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      className={`items-center rounded-full px-4 py-3 ${
        variant === "primary"
          ? "bg-black dark:bg-white"
          : "border border-neutral-300 dark:border-neutral-700"
      } ${disabled ? "opacity-50" : ""}`}
    >
      <Text
        className={`text-base font-medium ${
          variant === "primary"
            ? "text-white dark:text-black"
            : variant === "destructive"
              ? "text-red-600"
              : "text-black dark:text-white"
        }`}
      >
        {title}
      </Text>
    </Pressable>
  );
}
