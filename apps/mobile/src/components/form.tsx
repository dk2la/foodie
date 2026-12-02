import type { ReactNode } from "react";
import { Text, TextInput, View } from "react-native";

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
