import type { ReactNode } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <View className="gap-2">
      <Text className="text-sm font-medium uppercase text-neutral-500">{label}</Text>
      {hint && <Text className="text-sm text-neutral-500">{hint}</Text>}
      {children}
    </View>
  );
}

/** A number typed as text, red when it could not be read. */
export function NumberField({
  label,
  value,
  onChange,
  invalid,
  integer = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
  integer?: boolean;
}) {
  return (
    <Field label={label}>
      <TextInput
        value={value}
        onChangeText={onChange}
        keyboardType={integer ? "number-pad" : "decimal-pad"}
        accessibilityLabel={label}
        className={`rounded-xl border px-3 py-2 text-base text-black dark:text-white ${
          invalid ? "border-red-500" : "border-neutral-300 dark:border-neutral-700"
        }`}
      />
    </Field>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return <Text className="text-center text-red-600">{children}</Text>;
}

export function Button({
  label,
  onPress,
  busy = false,
  primary = false,
  destructive = false,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  primary?: boolean;
  destructive?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      className={`items-center rounded-full px-4 py-3 ${
        primary ? "bg-black dark:bg-white" : "border border-neutral-300 dark:border-neutral-700"
      } ${busy ? "opacity-50" : ""}`}
    >
      <Text
        className={`text-base font-medium ${
          primary
            ? "text-white dark:text-black"
            : destructive
              ? "text-red-600"
              : "text-black dark:text-white"
        }`}
      >
        {label}
      </Text>
    </Pressable>
  );
}
