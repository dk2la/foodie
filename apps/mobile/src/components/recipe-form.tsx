import {
  DIFFICULTIES,
  type RecipeInput,
  recipeInputSchema,
  type ValidRecipeInput,
} from "@foodie/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { type ReactNode, useState } from "react";
import {
  type Control,
  Controller,
  useController,
  useFieldArray,
  useForm,
  useWatch,
} from "react-hook-form";
import { useTranslation } from "react-i18next";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import {
  Button,
  Chips,
  Label,
  NumberField,
  QuantityField,
  TextField,
} from "@/components/form-fields";
import { ProductField } from "@/components/product-field";
import {
  emptyIngredient,
  emptyRecipe,
  emptyStep,
  parseTags,
  withoutIngredientKey,
} from "@/lib/recipe-form";

type Form = Control<RecipeInput, unknown, ValidRecipeInput>;

/** The Recipe form, validated with the same shared schema as the API. */
export function RecipeForm({
  initial,
  onSubmit,
  saving,
  saveFailed,
  header,
  footer,
}: {
  /** The Recipe being edited; a new Recipe starts empty. */
  initial?: RecipeInput;
  onSubmit: (recipe: ValidRecipeInput) => void;
  saving: boolean;
  saveFailed: boolean;
  /** Shown above the fields, e.g. the photo. */
  header?: ReactNode;
  /** Shown under the Save button, e.g. Delete when editing. */
  footer?: ReactNode;
}) {
  const { t } = useTranslation();
  const { control, handleSubmit, getValues, setValue, formState } = useForm<
    RecipeInput,
    unknown,
    ValidRecipeInput
  >({ resolver: zodResolver(recipeInputSchema), defaultValues: initial ?? emptyRecipe() });
  const groups = useFieldArray({ control, name: "ingredientGroups" });
  const steps = useFieldArray({ control, name: "steps" });

  /** Removing an Ingredient also unlinks it from the Steps. */
  function unlinkIngredients(keys: string[]) {
    let current = getValues("steps");
    for (const key of keys) current = withoutIngredientKey(current, key);
    setValue("steps", current);
  }

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-white dark:bg-black"
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="gap-5 p-4 pb-16">
        {header}
        <Controller
          control={control}
          name="title"
          render={({ field, fieldState }) => (
            <TextField
              label={t("recipeForm.name")}
              placeholder={t("recipeForm.namePlaceholder")}
              invalid={!!fieldState.error}
              value={field.value}
              onChange={(v) => field.onChange(v ?? "")}
            />
          )}
        />
        <Controller
          control={control}
          name="description"
          render={({ field, fieldState }) => (
            <TextField
              label={t("recipeForm.description")}
              multiline
              invalid={!!fieldState.error}
              value={field.value}
              onChange={(v) => field.onChange(v ?? "")}
            />
          )}
        />
        <View className="flex-row gap-3">
          <Controller
            control={control}
            name="servings"
            render={({ field, fieldState }) => (
              <NumberField
                label={t("recipeForm.servings")}
                invalid={!!fieldState.error}
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
          {(["prepMinutes", "cookMinutes", "totalMinutes"] as const).map((name) => (
            <Controller
              key={name}
              control={control}
              name={name}
              render={({ field, fieldState }) => (
                <NumberField
                  label={t(`recipeForm.${name}`)}
                  invalid={!!fieldState.error}
                  value={field.value}
                  onChange={field.onChange}
                />
              )}
            />
          ))}
        </View>
        <Controller
          control={control}
          name="difficulty"
          render={({ field }) => (
            <View className="gap-1">
              <Label>{t("recipeForm.difficulty")}</Label>
              <Chips
                options={DIFFICULTIES.map((d) => ({
                  value: d,
                  label: t(`recipes.difficulty.${d}`),
                }))}
                selected={field.value}
                onSelect={(d) => field.onChange(field.value === d ? null : d)}
              />
            </View>
          )}
        />
        <Controller
          control={control}
          name="cuisine"
          render={({ field, fieldState }) => (
            <TextField
              label={t("recipeForm.cuisine")}
              nullable
              invalid={!!fieldState.error}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <Controller
          control={control}
          name="tags"
          render={({ field, fieldState }) => (
            <TagsField
              invalid={!!fieldState.error}
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        />

        <Text className="text-xl font-semibold text-black dark:text-white">
          {t("recipes.ingredients")}
        </Text>
        {groups.fields.map((group, g) => (
          <IngredientGroupEditor
            key={group.id}
            control={control}
            index={g}
            showName={groups.fields.length > 1}
            onRemove={
              groups.fields.length > 1
                ? () => {
                    const keys = getValues(`ingredientGroups.${g}.ingredients`).map((i) => i.key);
                    unlinkIngredients(keys);
                    groups.remove(g);
                  }
                : undefined
            }
            onRemoveIngredient={(key) => unlinkIngredients([key])}
          />
        ))}
        <Button
          variant="secondary"
          title={t("recipeForm.addGroup")}
          onPress={() => groups.append({ name: null, ingredients: [emptyIngredient()] })}
        />

        <Text className="text-xl font-semibold text-black dark:text-white">
          {t("recipes.steps")}
        </Text>
        {steps.fields.map((step, s) => (
          <StepEditor
            key={step.id}
            control={control}
            index={s}
            onRemove={steps.fields.length > 1 ? () => steps.remove(s) : undefined}
          />
        ))}
        <Button
          variant="secondary"
          title={t("recipeForm.addStep")}
          onPress={() => steps.append(emptyStep())}
        />

        <Text className="text-xl font-semibold text-black dark:text-white">
          {t("recipes.source")}
        </Text>
        <Controller
          control={control}
          name="source.url"
          render={({ field, fieldState }) => (
            <TextField
              label={t("recipeForm.sourceUrl")}
              nullable
              autoCapitalize="none"
              keyboardType="url"
              invalid={!!fieldState.error}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <Controller
          control={control}
          name="source.author"
          render={({ field, fieldState }) => (
            <TextField
              label={t("recipeForm.sourceAuthor")}
              nullable
              invalid={!!fieldState.error}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />

        {formState.submitCount > 0 && !formState.isValid ? (
          <Text className="text-base text-red-600">{t("recipeForm.invalid")}</Text>
        ) : null}
        {saveFailed ? (
          <Text className="text-base text-red-600">{t("recipeForm.saveFailed")}</Text>
        ) : null}
        <Button
          title={saving ? t("recipeForm.saving") : t("recipeForm.save")}
          disabled={saving}
          onPress={handleSubmit(onSubmit)}
        />
        {footer}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function TagsField({
  value,
  onChange,
  invalid,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  invalid: boolean;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(value.join(", "));
  return (
    <TextField
      label={t("recipeForm.tags")}
      autoCapitalize="none"
      invalid={invalid}
      value={text}
      onChange={(next) => {
        setText(next ?? "");
        onChange(parseTags(next ?? ""));
      }}
    />
  );
}

function IngredientGroupEditor({
  control,
  index,
  showName,
  onRemove,
  onRemoveIngredient,
}: {
  control: Form;
  index: number;
  showName: boolean;
  onRemove?: () => void;
  onRemoveIngredient: (key: string) => void;
}) {
  const { t } = useTranslation();
  const ingredients = useFieldArray({ control, name: `ingredientGroups.${index}.ingredients` });

  return (
    <View className="gap-4 rounded-2xl border border-neutral-200 p-3 dark:border-neutral-800">
      {showName ? (
        <Controller
          control={control}
          name={`ingredientGroups.${index}.name`}
          render={({ field, fieldState }) => (
            <TextField
              placeholder={t("recipeForm.groupName")}
              nullable
              invalid={!!fieldState.error}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
      ) : null}
      {ingredients.fields.map((ingredient, i) => {
        const path = `ingredientGroups.${index}.ingredients.${i}` as const;
        return (
          <View key={ingredient.id} className="gap-2">
            <IngredientNameField control={control} path={path} />
            <Controller
              control={control}
              name={`${path}.quantity`}
              render={({ field, fieldState }) => (
                <QuantityField
                  invalid={!!fieldState.error}
                  value={field.value}
                  onChange={field.onChange}
                />
              )}
            />
            <Controller
              control={control}
              name={`${path}.note`}
              render={({ field, fieldState }) => (
                <TextField
                  placeholder={t("recipeForm.note")}
                  nullable
                  invalid={!!fieldState.error}
                  value={field.value}
                  onChange={field.onChange}
                />
              )}
            />
            {ingredients.fields.length > 1 ? (
              <LinkButton
                title={t("recipeForm.remove")}
                onPress={() => {
                  onRemoveIngredient(ingredient.key);
                  ingredients.remove(i);
                }}
              />
            ) : null}
          </View>
        );
      })}
      <LinkButton
        title={t("recipeForm.addIngredient")}
        onPress={() => ingredients.append(emptyIngredient())}
      />
      {onRemove ? <LinkButton title={t("recipeForm.removeGroup")} onPress={onRemove} /> : null}
    </View>
  );
}

/** Ingredient name and its Product, edited together by the autocomplete. */
function IngredientNameField({
  control,
  path,
}: {
  control: Form;
  path: `ingredientGroups.${number}.ingredients.${number}`;
}) {
  const name = useController({ control, name: `${path}.name` });
  const productId = useController({ control, name: `${path}.productId` });
  return (
    <ProductField
      name={name.field.value}
      productId={productId.field.value ?? null}
      invalid={!!name.fieldState.error || !!productId.fieldState.error}
      onChange={(v) => {
        name.field.onChange(v.name);
        productId.field.onChange(v.productId);
      }}
    />
  );
}

function StepEditor({
  control,
  index,
  onRemove,
}: {
  control: Form;
  index: number;
  onRemove?: () => void;
}) {
  const { t } = useTranslation();
  const groups = useWatch({ control, name: "ingredientGroups" });
  const named = groups.flatMap((g) => g.ingredients).filter((i) => i.name.trim() !== "");

  return (
    <View className="gap-2 rounded-2xl border border-neutral-200 p-3 dark:border-neutral-800">
      <Label>{t("recipeForm.step", { number: index + 1 })}</Label>
      <Controller
        control={control}
        name={`steps.${index}.text`}
        render={({ field, fieldState }) => (
          <TextField
            placeholder={t("recipeForm.stepPlaceholder")}
            multiline
            invalid={!!fieldState.error}
            value={field.value}
            onChange={(v) => field.onChange(v ?? "")}
          />
        )}
      />
      <Controller
        control={control}
        name={`steps.${index}.timerSeconds`}
        render={({ field, fieldState }) => (
          <NumberField
            label={t("recipeForm.timerMinutes")}
            invalid={!!fieldState.error}
            value={typeof field.value === "number" ? field.value / 60 : null}
            onChange={(minutes) =>
              field.onChange(minutes === null ? null : Math.round(minutes * 60))
            }
          />
        )}
      />
      {named.length > 0 ? (
        <Controller
          control={control}
          name={`steps.${index}.ingredientKeys`}
          render={({ field }) => {
            const keys = field.value ?? [];
            return (
              <View className="gap-1">
                <Label>{t("recipeForm.stepIngredients")}</Label>
                <Chips
                  options={named.map((i) => ({ value: i.key, label: i.name }))}
                  selected={keys}
                  onSelect={(key) =>
                    field.onChange(
                      keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key],
                    )
                  }
                />
              </View>
            );
          }}
        />
      ) : null}
      {onRemove ? <LinkButton title={t("recipeForm.remove")} onPress={onRemove} /> : null}
    </View>
  );
}

function LinkButton({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="self-start py-1">
      <Text className="text-base text-neutral-600 underline dark:text-neutral-400">{title}</Text>
    </Pressable>
  );
}
