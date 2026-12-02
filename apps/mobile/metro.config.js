const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const { withNativeWind } = require("nativewind/metro");

// Expo default config plus Sentry debug IDs, so crash stack traces map to source.
const config = getSentryExpoConfig(__dirname);

module.exports = withNativeWind(config, { input: "./src/global.css" });
