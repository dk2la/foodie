import type { ConfigContext, ExpoConfig } from "expo/config";

// Local API from `pnpm --filter @foodie/api dev`. Builds set EXPO_PUBLIC_API_URL.
const DEFAULT_API_URL = "http://localhost:8080";

// Privacy policy, terms and support pages (`apps/site` on Cloudflare Pages, docs/site.md).
// Builds override it with EXPO_PUBLIC_SITE_URL, e.g. once the site has its own domain.
const DEFAULT_SITE_URL = "https://foodie-site.pages.dev";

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
  plugins: [
    "expo-router",
    "expo-status-bar",
    "expo-localization",
    [
      "@sentry/react-native/expo",
      {
        organization: process.env.SENTRY_ORG,
        project: process.env.SENTRY_PROJECT,
        // Source maps upload only when the build has a token; otherwise the build still passes.
        disableAutoUpload: !process.env.SENTRY_AUTH_TOKEN,
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? DEFAULT_API_URL,
    siteUrl: process.env.EXPO_PUBLIC_SITE_URL || DEFAULT_SITE_URL,
    // Public client keys; absent locally, so crash reporting and analytics stay off.
    sentryDsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
    posthogKey: process.env.EXPO_PUBLIC_POSTHOG_KEY,
    posthogHost: process.env.EXPO_PUBLIC_POSTHOG_HOST,
    // RevenueCat public SDK keys; absent locally, so the paywall stays off (docs/pro.md).
    revenueCatAppleKey: process.env.EXPO_PUBLIC_REVENUECAT_APPLE_KEY,
    revenueCatGoogleKey: process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY,
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
  },
});
