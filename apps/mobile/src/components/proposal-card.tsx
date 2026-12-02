import type { Proposal, RecipeProposal } from "@foodie/shared";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Alert, Text, View } from "react-native";
import { Button } from "@/components/form-fields";
import { ProposalError, useDecideProposal } from "@/lib/nutritionist";
import { formatAmount } from "@/lib/recipe-card";

/**
 * A Proposal in a Conversation (ADR 0059): what the Nutritionist suggests, with confirm and
 * reject. Nothing changes until the User confirms. `decidable` is false while the reply that
 * made it is still streaming (it is not saved yet).
 */
export function ProposalCard({
  conversationId,
  proposal,
  decidable,
}: {
  conversationId: string;
  proposal: Proposal;
  decidable: boolean;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const decide = useDecideProposal(conversationId);

  const run = (action: "confirm" | "reject") =>
    decide.mutate(
      { proposalId: proposal.id, action },
      {
        onError: (error) =>
          Alert.alert(
            t(
              error instanceof ProposalError && error.code === "outdated"
                ? "nutritionist.proposal.outdated"
                : "nutritionist.actionFailed",
            ),
          ),
      },
    );

  const recipeId = proposal.result?.recipeId;
  return (
    <View className="gap-3 self-stretch rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
      <RecipeProposalBody proposal={proposal} />
      {proposal.status === "pending" ? (
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Button
              title={t("nutritionist.proposal.save")}
              disabled={!decidable || decide.isPending}
              onPress={() => run("confirm")}
            />
          </View>
          <View className="flex-1">
            <Button
              variant="secondary"
              title={t("nutritionist.proposal.dismiss")}
              disabled={!decidable || decide.isPending}
              onPress={() => run("reject")}
            />
          </View>
        </View>
      ) : proposal.status === "confirmed" ? (
        <View className="flex-row items-center justify-between gap-2">
          <Text className="flex-1 text-sm text-neutral-500">
            {t("nutritionist.proposal.saved")}
          </Text>
          {recipeId ? (
            <Button
              variant="secondary"
              title={t("nutritionist.proposal.open")}
              onPress={() => router.push({ pathname: "/recipes/[id]", params: { id: recipeId } })}
            />
          ) : null}
        </View>
      ) : (
        <Text className="text-sm text-neutral-500">{t("nutritionist.proposal.dismissed")}</Text>
      )}
    </View>
  );
}

/** A proposed Recipe: title, Servings, Ingredients and Nutrition per serving computed by code. */
function RecipeProposalBody({ proposal }: { proposal: RecipeProposal }) {
  const { t, i18n } = useTranslation();
  const { recipe, nutrition } = proposal.content;
  const { perServing, uncounted } = nutrition;
  const grams = (value: number) => t("recipeCard.grams", { value: Math.round(value) });
  return (
    <>
      <Text className="text-xs uppercase text-neutral-500">
        {t("nutritionist.proposal.newRecipe")}
      </Text>
      <Text className="text-lg font-semibold text-black dark:text-white">{recipe.title}</Text>
      {recipe.description ? (
        <Text className="text-sm text-neutral-600 dark:text-neutral-400">{recipe.description}</Text>
      ) : null}
      <Text className="text-sm text-neutral-500">
        {`${t("recipeCard.servings")}: ${recipe.servings}`}
      </Text>
      <View className="gap-1">
        {recipe.ingredientGroups
          .flatMap((g) => g.ingredients)
          .map((i) => (
            <Text key={i.key} className="text-sm text-black dark:text-white">
              {`• ${i.name}${
                i.quantity
                  ? ` — ${formatAmount(i.quantity.amount, i18n.language)} ${t(`units.${i.quantity.unit}`)}`
                  : ""
              }`}
            </Text>
          ))}
      </View>
      <Text className="text-sm text-black dark:text-white">
        {`${t("recipeCard.nutrition")}: ${t("recipeCard.kcal", {
          value: Math.round(perServing.calories),
        })} · ${t("recipeCard.protein")} ${grams(perServing.protein)} · ${t("recipeCard.fat")} ${grams(
          perServing.fat,
        )} · ${t("recipeCard.carbs")} ${grams(perServing.carbs)}`}
      </Text>
      {uncounted.length ? (
        <Text className="text-sm text-amber-600 dark:text-amber-500">
          {`* ${t("recipeCard.notCounted", { names: uncounted.join(", ") })}`}
        </Text>
      ) : null}
    </>
  );
}
