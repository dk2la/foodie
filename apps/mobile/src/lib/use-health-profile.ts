import type { HealthProfile } from "@foodie/api";
import type {
  HealthProfileInput,
  HEALTH_CONSENT_VERSION as SharedConsentVersion,
} from "@foodie/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "./api";
import { asksForConsentAgain } from "./health-form";

// Health data stays between the app and the API: never log it, track it or attach it to errors.

/**
 * The consent text version this build shows. Type-checked against the API's version,
 * so a new consent text cannot ship without updating the app.
 */
export const HEALTH_CONSENT_VERSION: typeof SharedConsentVersion = "2026-12-01";

const KEY = ["health-profile"];

/** The User's Health Profile; null until they consent. */
export function useHealthProfile() {
  return useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<HealthProfile | null> => {
      const res = await api["health-profile"].$get();
      if (!res.ok) throw new Error(`Loading the Health Profile failed with HTTP ${res.status}`);
      return (await res.json()).healthProfile;
    },
  });
}

/** True when the User consented to the consent text this build shows. */
export function hasCurrentConsent(profile: HealthProfile | null | undefined): boolean {
  return profile?.consent.version === HEALTH_CONSENT_VERSION;
}

type JsonResponse = { ok: boolean; status: number; json(): Promise<unknown> };

function useHealthMutation<T>(
  request: (arg: T) => Promise<JsonResponse>,
  what: string,
  afterSuccess?: () => unknown,
  afterError?: (error: Error) => unknown,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (arg: T) => {
      const res = await request(arg);
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
        throw new HealthProfileError(what, res.status, body?.error);
      }
      return ((await res.json()) as { healthProfile: HealthProfile | null }).healthProfile;
    },
    onSuccess: (profile) => {
      queryClient.setQueryData(KEY, profile);
      void afterSuccess?.();
    },
    onError: (error) => void afterError?.(error),
  });
}

export class HealthProfileError extends Error {
  constructor(
    what: string,
    readonly status: number,
    /** The API's error code, such as `consent_outdated`. */
    readonly code?: unknown,
  ) {
    super(`${what} failed with HTTP ${status}`);
  }
}

export function useGiveConsent() {
  return useHealthMutation(
    () => api["health-profile"].consent.$put({ json: { version: HEALTH_CONSENT_VERSION } }),
    "Giving consent",
  );
}

/**
 * Withdraws consent; the API deletes the stored health data and the Nutritionist Conversations
 * (ADR 0018), so cached Conversations are dropped too.
 */
export function useWithdrawConsent() {
  const queryClient = useQueryClient();
  return useHealthMutation(
    () => api["health-profile"].consent.$delete(),
    "Withdrawing consent",
    () => queryClient.resetQueries({ queryKey: ["conversations"] }),
  );
}

/**
 * Saves the Health Profile. When the API refuses because the consent is outdated or gone
 * (ADR 0018), the Health Profile is reloaded, so the screen shows the consent again.
 */
export function useSaveHealthProfile() {
  const queryClient = useQueryClient();
  return useHealthMutation(
    (json: HealthProfileInput) => api["health-profile"].$put({ json }),
    "Saving the Health Profile",
    undefined,
    (error) => asksForConsentAgain(error) && queryClient.invalidateQueries({ queryKey: KEY }),
  );
}

/** Product autocomplete: searches once the User pauses typing. */
export function useProductSearch(query: string) {
  const lang = useTranslation().i18n.language;
  const [debounced, setDebounced] = useState(query.trim());
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  return useQuery({
    queryKey: ["products", "search", lang, debounced],
    enabled: debounced.length >= 2,
    queryFn: async () => {
      const res = await api.products.search.$get({ query: { q: debounced, lang, limit: "8" } });
      if (!res.ok) throw new Error(`Product search failed with HTTP ${res.status}`);
      return (await res.json()).products;
    },
  });
}
