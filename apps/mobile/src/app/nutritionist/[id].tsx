import { CONVERSATION_LIMITS } from "@foodie/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Fragment, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/form-fields";
import { ProposalCard } from "@/components/proposal-card";
import { aiErrorMessageKey } from "@/lib/ai-errors";
import { safetyNoteTexts } from "@/lib/nutritionist-chat";
import {
  OfflineError,
  useConversation,
  useDeleteConversation,
  useIsOnline,
  useNutritionistChat,
  useRenameConversation,
} from "@/lib/nutritionist";
import { hasCurrentConsent, useHealthProfile } from "@/lib/use-health-profile";

/** One Conversation with the Nutritionist: its messages, the reply streaming in, rename and delete. */
export default function ConversationScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const conversation = useConversation(id);
  const chat = useNutritionistChat(id);
  const rename = useRenameConversation(id);
  const remove = useDeleteConversation(id);
  const online = useIsOnline();
  const [draft, setDraft] = useState("");
  const [title, setTitle] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);

  const saved = conversation.data ?? null;
  const messages = saved?.messages ?? [];
  const pending = chat.pending;

  function send() {
    const text = draft.trim();
    if (!text || pending) return;
    setDraft("");
    void chat.send(text);
  }

  const confirmDelete = () =>
    Alert.alert(t("nutritionist.deleteTitle"), t("nutritionist.deleteMessage"), [
      { text: t("recipeEdit.cancel"), style: "cancel" },
      {
        text: t("recipeEdit.deleteConfirm"),
        style: "destructive",
        onPress: () =>
          remove.mutate(undefined, {
            onSuccess: () => router.back(),
            onError: () => Alert.alert(t("nutritionist.actionFailed")),
          }),
      },
    ]);

  function saveTitle() {
    const next = title?.trim();
    if (!next) return setTitle(null);
    rename.mutate(next, {
      onSuccess: () => setTitle(null),
      onError: () => Alert.alert(t("nutritionist.actionFailed")),
    });
  }

  const error = chat.error;
  const errorText =
    error === null
      ? null
      : error instanceof OfflineError
        ? t("nutritionist.offline")
        : t(aiErrorMessageKey(error, "nutritionist.replyFailed"));

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: saved?.title ?? t("nutritionist.newTitle"),
          headerRight: saved
            ? () => (
                <View className="flex-row gap-4">
                  <Pressable accessibilityRole="button" onPress={() => setTitle(saved.title)}>
                    <Text className="text-base text-blue-600">{t("nutritionist.rename")}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={confirmDelete}>
                    <Text className="text-base text-red-600">{t("recipeEdit.delete")}</Text>
                  </Pressable>
                </View>
              )
            : undefined,
        }}
      />
      <SafeAreaView edges={["bottom"]} className="flex-1 bg-white dark:bg-black">
        <KeyboardAvoidingView
          className="flex-1"
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={Platform.OS === "ios" ? 100 : 0}
        >
          {title !== null ? (
            <View className="flex-row items-center gap-2 border-b border-neutral-200 p-3 dark:border-neutral-800">
              <TextInput
                className="flex-1 rounded-xl border border-neutral-300 px-3 py-2 text-base text-black dark:border-neutral-700 dark:text-white"
                value={title}
                onChangeText={setTitle}
                maxLength={CONVERSATION_LIMITS.title}
                autoFocus
                onSubmitEditing={saveTitle}
              />
              <Button
                title={t("nutritionist.save")}
                disabled={rename.isPending}
                onPress={saveTitle}
              />
            </View>
          ) : null}
          <Notice />
          {conversation.isPending ? (
            <ActivityIndicator className="mt-8" />
          ) : conversation.isError ? (
            <View className="items-center gap-3 p-6">
              <Text className="text-base text-black dark:text-white">
                {t("nutritionist.loadFailed")}
              </Text>
              <Button
                variant="secondary"
                title={t("recipes.retry")}
                onPress={() => conversation.refetch()}
              />
            </View>
          ) : (
            <ScrollView
              ref={scroll}
              className="flex-1"
              contentContainerClassName="gap-3 p-4"
              // Keep the latest words in view while the reply streams.
              onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
            >
              {messages.length === 0 && !pending ? (
                <Text className="mt-8 text-center text-base text-neutral-500">
                  {t("nutritionist.intro")}
                </Text>
              ) : null}
              {messages.map((m) => (
                <Fragment key={m.id}>
                  {m.text ? <Bubble from={m.role} text={m.text} /> : null}
                  {m.safetyNote
                    ? safetyNoteTexts(m.safetyNote).map(({ key, values }) => (
                        <Text
                          key={key}
                          className="self-start rounded-xl bg-amber-100 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                        >
                          {t(key, values)}
                        </Text>
                      ))
                    : null}
                  {m.proposals.map((p) => (
                    <ProposalCard key={p.id} conversationId={id} proposal={p} decidable />
                  ))}
                </Fragment>
              ))}
              {pending ? (
                <>
                  <Bubble from="user" text={pending.text} />
                  {pending.reply ? <Bubble from="assistant" text={pending.reply} /> : null}
                  {pending.proposals.map((p) => (
                    <ProposalCard key={p.id} conversationId={id} proposal={p} decidable={false} />
                  ))}
                  {pending.reply || pending.proposals.length ? null : (
                    <ActivityIndicator className="self-start" />
                  )}
                </>
              ) : null}
              {errorText ? <Text className="text-sm text-red-600">{errorText}</Text> : null}
            </ScrollView>
          )}
          <View className="flex-row items-end gap-2 border-t border-neutral-200 p-3 dark:border-neutral-800">
            <TextInput
              className="max-h-32 flex-1 rounded-2xl border border-neutral-300 px-3 py-2.5 text-base text-black dark:border-neutral-700 dark:text-white"
              placeholder={online ? t("nutritionist.placeholder") : t("nutritionist.offline")}
              placeholderTextColor="#a3a3a3"
              value={draft}
              onChangeText={setDraft}
              maxLength={CONVERSATION_LIMITS.message}
              multiline
              editable={online}
            />
            <Button
              title={t("nutritionist.send")}
              disabled={!online || !!pending || !draft.trim()}
              onPress={send}
            />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </>
  );
}

/**
 * Always in view: the Nutritionist is not medical advice. With a Red Flag in the Health Profile,
 * also that it builds no plan and refers to a doctor, as the API's Red Flag gate does (ADR 0006).
 */
function Notice() {
  const { t } = useTranslation();
  const profile = useHealthProfile().data;
  const result = profile && hasCurrentConsent(profile) ? profile.dailyTargets : null;
  const list =
    result?.status === "red_flags"
      ? result.redFlags.map((flag) => t(`targets.redFlag.${flag}`)).join(", ")
      : null;
  return (
    <View className="gap-1 border-b border-neutral-200 px-4 py-2 dark:border-neutral-800">
      {list ? (
        <Text className="text-sm text-amber-700 dark:text-amber-400">
          {t("nutritionist.redFlags", { list })}
        </Text>
      ) : null}
      <Text className="text-xs text-neutral-500">{t("nutritionist.disclaimer")}</Text>
    </View>
  );
}

function Bubble({ from, text }: { from: "user" | "assistant"; text: string }) {
  const mine = from === "user";
  return (
    <View
      className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${
        mine ? "self-end bg-black dark:bg-white" : "self-start bg-neutral-100 dark:bg-neutral-900"
      }`}
    >
      <Text
        selectable
        className={`text-base ${mine ? "text-white dark:text-black" : "text-black dark:text-white"}`}
      >
        {text}
      </Text>
    </View>
  );
}
