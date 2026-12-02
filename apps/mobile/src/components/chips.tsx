import { Pressable, Text, View } from "react-native";

type Option<T extends string> = { value: T; label: string };

function Chip({
  label,
  selected,
  role,
  onPress,
}: {
  label: string;
  selected: boolean;
  role: "radio" | "checkbox";
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={role === "radio" ? { selected } : { checked: selected }}
      onPress={onPress}
      className={`rounded-full border px-3 py-1.5 ${
        selected
          ? "border-black bg-black dark:border-white dark:bg-white"
          : "border-neutral-300 dark:border-neutral-700"
      }`}
    >
      <Text className={selected ? "text-white dark:text-black" : "text-black dark:text-white"}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Pick one option or none: tapping the selected chip clears it. */
export function SingleChoice<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Option<T>[];
  value: T | null;
  onChange: (value: T | null) => void;
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map((o) => (
        <Chip
          key={o.value}
          label={o.label}
          role="radio"
          selected={o.value === value}
          onPress={() => onChange(o.value === value ? null : o.value)}
        />
      ))}
    </View>
  );
}

export function MultiChoice<T extends string>({
  options,
  values,
  onChange,
}: {
  options: Option<T>[];
  values: T[];
  onChange: (values: T[]) => void;
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map((o) => {
        const selected = values.includes(o.value);
        return (
          <Chip
            key={o.value}
            label={o.label}
            role="checkbox"
            selected={selected}
            onPress={() =>
              onChange(selected ? values.filter((v) => v !== o.value) : [...values, o.value])
            }
          />
        );
      })}
    </View>
  );
}
