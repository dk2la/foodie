import { useIsMutating, useMutation } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { queryClient, registerOfflineMutation } from "@/lib/offline";
import { useMe } from "@/lib/use-me";
import { setLanguage } from "./index";
import { DEFAULT_LANGUAGE, isLanguage, type Language, syncLanguage } from "./languages";

// The UI language saved to the User (issue #8), the first user of the offline foundation:
// changed offline, it is queued and sent when the connection returns.

const SAVE_LANGUAGE = ["me", "language"];

/** `changedAt` orders edits on the server: the latest one wins (ADR 0004). */
type LanguageEdit = { language: Language; changedAt: string };
type Saved = { language: Language | null };
type Me = NonNullable<ReturnType<typeof useMe>["data"]>;

registerOfflineMutation<LanguageEdit, Saved>(queryClient, SAVE_LANGUAGE, {
  mutationFn: async (edit) => {
    const res = await api.me.language.$put({ json: edit });
    if (!res.ok) throw new Error(`Saving the language failed with HTTP ${res.status}`);
    return res.json();
  },
  // The server answers with the language it kept, which is newer if another device changed it.
  onSuccess: ({ language }) => {
    queryClient.setQueryData(["me"], (me: Me | undefined) =>
      me ? { ...me, user: { ...me.user, language } } : me,
    );
  },
});

/** Changes the UI language on the device now and saves it to the User, now or once online. */
export function useChangeLanguage() {
  const { mutate } = useMutation<Saved, Error, LanguageEdit>({ mutationKey: SAVE_LANGUAGE });
  return (language: Language) => {
    setLanguage(language);
    mutate({ language, changedAt: new Date().toISOString() });
  };
}

/** Keeps the device's UI language and the User's in step; mount once at the root. */
export function useLanguageSync() {
  const saved = useMe().data?.user.language;
  const savingOnDevice = useIsMutating({ mutationKey: SAVE_LANGUAGE }) > 0;
  const { i18n } = useTranslation();
  const device = isLanguage(i18n.language) ? i18n.language : DEFAULT_LANGUAGE;
  const { mutate } = useMutation<Saved, Error, LanguageEdit>({ mutationKey: SAVE_LANGUAGE });
  // Uploads the device language once per launch, so a failing request is not retried in a loop.
  const uploaded = useRef(false);

  useEffect(() => {
    if (saved === undefined) return;
    const action = syncLanguage({ saved, device, savingOnDevice });
    if (!action) return;
    if ("adopt" in action) setLanguage(action.adopt);
    // Not a choice the user made: dated at the epoch so any real choice, on any device, wins.
    else if (!uploaded.current) {
      uploaded.current = true;
      mutate({ language: action.save, changedAt: new Date(0).toISOString() });
    }
  }, [saved, device, savingOnDevice, mutate]);
}
