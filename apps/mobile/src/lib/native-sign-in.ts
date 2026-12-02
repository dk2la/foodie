import { GoogleSignin, isSuccessResponse } from "@react-native-google-signin/google-signin";
import * as AppleAuthentication from "expo-apple-authentication";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";
import type { Identity } from "./account-linking";

const extra = Constants.expoConfig?.extra as
  | { googleWebClientId?: string; googleIosClientId?: string }
  | undefined;
const googleWebClientId = extra?.googleWebClientId;

/** Google needs its OAuth client IDs baked into the build (docs/sign-in.md). */
export const isGoogleConfigured =
  Boolean(googleWebClientId) && (Platform.OS !== "ios" || Boolean(extra?.googleIosClientId));

if (isGoogleConfigured) {
  // The ID token's audience is the web client ID, which the API accepts.
  GoogleSignin.configure({ webClientId: googleWebClientId, iosClientId: extra?.googleIosClientId });
}

/** Sign in with Apple exists only on iOS. */
export async function isAppleAvailable(): Promise<boolean> {
  return Platform.OS === "ios" && (await AppleAuthentication.isAvailableAsync());
}

/** Shows Apple's sheet; null when the person cancels. */
export async function signInWithApple(): Promise<Identity | null> {
  const nonce = Crypto.randomUUID();
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce,
    });
    if (!credential.identityToken) throw new Error("Apple returned no identity token");
    return { provider: "apple", idToken: credential.identityToken, nonce };
  } catch (error) {
    if ((error as { code?: string }).code === "ERR_REQUEST_CANCELED") return null;
    throw error;
  }
}

/** Shows Google's account picker; null when the person cancels. */
export async function signInWithGoogle(): Promise<Identity | null> {
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const res = await GoogleSignin.signIn();
  if (!isSuccessResponse(res)) return null;
  // Forget the Google session in the app, so the picker shows again next time.
  await GoogleSignin.signOut();
  if (!res.data.idToken) throw new Error("Google returned no ID token");
  return { provider: "google", idToken: res.data.idToken };
}
