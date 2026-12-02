import { Link, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/form-fields";
import { newConversationId, useConversations, useIsOnline } from "@/lib/nutritionist";
import { requirePro } from "@/lib/pro";

/** The Nutritionist (Pro): the User's Conversations and a way to start a new one. */
export default function NutritionistScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const conversations = useConversations();
  const online = useIsOnline();

  async function start() {
    if (await requirePro("nutritionist")) {
      router.push({ pathname: "/nutritionist/[id]", params: { id: newConversationId() } });
    }
  }

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-black">
      <View className="flex-row items-center justify-between px-4 py-3">
        <Text className="text-3xl font-semibold text-black dark:text-white">
          {t("tabs.nutritionist")}
        </Text>
        <Button
          testID="nutritionist-new"
          title={t("nutritionist.new")}
          disabled={!online}
          onPress={() => void start()}
        />
      </View>
      {online ? null : (
        <Text className="px-4 pb-2 text-sm text-neutral-500">{t("nutritionist.offline")}</Text>
      )}
      {conversations.isPending ? (
        <ActivityIndicator className="mt-8" />
      ) : conversations.isError ? (
        <View className="items-center gap-3 p-6">
          <Text className="text-base text-black dark:text-white">
            {t("nutritionist.loadFailed")}
          </Text>
          <Button
            variant="secondary"
            title={t("recipes.retry")}
            onPress={() => conversations.refetch()}
          />
        </View>
      ) : (
        <FlatList
          data={conversations.data}
          keyExtractor={(c) => c.id}
          refreshing={conversations.isRefetching}
          onRefresh={() => conversations.refetch()}
          contentContainerClassName="gap-2 px-4 pb-8"
          ListEmptyComponent={
            <Text className="mt-8 text-center text-base text-neutral-500">
              {t("nutritionist.empty")}
            </Text>
          }
          renderItem={({ item }) => (
            <Link href={{ pathname: "/nutritionist/[id]", params: { id: item.id } }} asChild>
              <Pressable className="gap-1 rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
                <Text numberOfLines={1} className="text-lg font-medium text-black dark:text-white">
                  {item.title}
                </Text>
                <Text className="text-sm text-neutral-500">
                  {new Date(item.updatedAt).toLocaleDateString(i18n.language)}
                </Text>
              </Pressable>
            </Link>
          )}
        />
      )}
    </SafeAreaView>
  );
}
