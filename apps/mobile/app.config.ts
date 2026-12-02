import type { ConfigContext, ExpoConfig } from "expo/config";

// Local API from `pnpm --filter @foodie/api dev`. Builds set EXPO_PUBLIC_API_URL.
const DEFAULT_API_URL = "http://localhost:8080";

// EAS project ID from `eas init` (expo.dev). Not a secret. Empty until the owner creates
// the project: EAS builds need it, local `expo start` does not. See docs/mobile-builds.md.
const EAS_PROJECT_ID = "";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Foodie",
  slug: "foodie",
  scheme: "foodie",
  version: "0.1.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: "com.foodie.app",
    supportsTablet: true,
  },
  android: {
    package: "com.foodie.app",
    adaptiveIcon: {
      backgroundColor: "#E6F4FE",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
  },
  web: {
    favicon: "./assets/favicon.png",
  },
  plugins: ["expo-router", "expo-status-bar"],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? DEFAULT_API_URL,
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
  },
});
