import type { ConfigContext, ExpoConfig } from "expo/config";

// Local API from `pnpm --filter @foodie/api dev`. Builds set EXPO_PUBLIC_API_URL.
const DEFAULT_API_URL = "http://localhost:8080";

// Privacy policy, terms and support pages (`apps/site` on Cloudflare Pages, docs/site.md).
// Builds override it with EXPO_PUBLIC_SITE_URL, e.g. once the site has its own domain.
const DEFAULT_SITE_URL = "https://foodie-site.pages.dev";
const SITE_URL = process.env.EXPO_PUBLIC_SITE_URL || DEFAULT_SITE_URL;

// Recipe Links `<site>/r/<id>` open in the app (ADR 0033, docs/site.md). The site serves the
// association files for this bundle id / package; a test in apps/site checks they match.
const SITE_HOST = new URL(SITE_URL).host;

// EAS project ID from `eas init` (expo.dev). Not a secret. Empty until the owner creates
// the project: EAS builds need it, local `expo start` does not. See docs/mobile-builds.md.
const EAS_PROJECT_ID = "ba1fa1dd-143d-4178-a26d-edaf3da36b92";

// Google OAuth client IDs (docs/sign-in.md). Without them the Google button is hidden.
const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

/** "123-abc.apps.googleusercontent.com" → "com.googleusercontent.apps.123-abc", the iOS URL scheme. */
function reversedClientId(clientId: string): string {
  return clientId.split(".").reverse().join(".");
}

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Foodie",
  slug: "foodie",
  scheme: "foodie",
  version: "0.1.2",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: "com.dk2la.foodie",
    supportsTablet: true,
    usesAppleSignIn: true,
    // Only the encryption built into iOS (HTTPS, CommonCrypto via expo-crypto), which is exempt
    // from export documentation; TestFlight then skips the "Missing Compliance" question.
    config: { usesNonExemptEncryption: false },
    associatedDomains: [`applinks:${SITE_HOST}`],
  },
  android: {
    package: "com.dk2la.foodie",
    // Firebase config for push (FCM, ADR 0057): a file EAS env var the build workflow sets from
    // the GOOGLE_SERVICES_JSON secret. Absent locally: no Android push token.
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON,
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [{ scheme: "https", host: SITE_HOST, pathPrefix: "/r/" }],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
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
    "expo-apple-authentication",
    "expo-notifications",
    // Widget extension for the Step Timers Live Activity (iOS, ADR 0035). No home screen widgets;
    // Android stays off here. Keep these IDs in step with ios.bundleIdentifier.
    [
      "expo-widgets",
      {
        bundleIdentifier: "com.dk2la.foodie.ExpoWidgetsTarget",
        groupIdentifier: "group.com.dk2la.foodie",
        enableAndroid: false,
        widgets: [],
      },
    ],
    // Sharing to the app opens Import (ADR 0054, 0060); `src/lib/share-intent.ts` routes it.
    // Android: an ACTION_SEND text/* intent filter. iOS: a share extension for links and text
    // that opens the app; it shares the widgets' App Group. One entry: the plugin runs once.
    [
      "expo-share-intent",
      {
        androidIntentFilters: ["text/*"],
        iosActivationRules: {
          NSExtensionActivationSupportsWebURLWithMaxCount: 1,
          NSExtensionActivationSupportsWebPageWithMaxCount: 1,
          NSExtensionActivationSupportsText: true,
        },
        iosShareExtensionName: "Foodie Share",
        iosShareExtensionBundleIdentifier: "com.dk2la.foodie.ShareExtension",
        iosAppGroupIdentifier: "group.com.dk2la.foodie",
      },
    ],
    [
      "expo-image-picker",
      {
        photosPermission: "Foodie uses your photos to add a picture to a recipe.",
        cameraPermission: "Foodie uses the camera to take a picture of a recipe.",
        microphonePermission: false,
      },
    ],
    // The Google plugin needs the iOS client ID; without it Google sign-in is off.
    ...(GOOGLE_IOS_CLIENT_ID
      ? [
          [
            "@react-native-google-signin/google-signin",
            { iosUrlScheme: reversedClientId(GOOGLE_IOS_CLIENT_ID) },
          ] as [string, unknown],
        ]
      : []),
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
    siteUrl: SITE_URL,
    // Public client keys; absent locally, so crash reporting and analytics stay off.
    sentryDsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
    posthogKey: process.env.EXPO_PUBLIC_POSTHOG_KEY,
    posthogHost: process.env.EXPO_PUBLIC_POSTHOG_HOST,
    // Public OAuth client IDs, not secrets.
    googleWebClientId: GOOGLE_WEB_CLIENT_ID,
    googleIosClientId: GOOGLE_IOS_CLIENT_ID,
    // RevenueCat public SDK keys; absent locally, so the paywall stays off (docs/pro.md).
    revenueCatAppleKey: process.env.EXPO_PUBLIC_REVENUECAT_APPLE_KEY,
    revenueCatGoogleKey: process.env.EXPO_PUBLIC_REVENUECAT_GOOGLE_KEY,
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
  },
});
