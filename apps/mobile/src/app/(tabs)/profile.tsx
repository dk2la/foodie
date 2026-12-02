import { Text } from "react-native";
import { PlaceholderScreen } from "@/components/placeholder-screen";
import { useApiHealth } from "@/lib/use-api-health";
import { useMe } from "@/lib/use-me";

export default function ProfileScreen() {
  const health = useApiHealth();
  const me = useMe();

  return (
    <PlaceholderScreen title="Profile">
      <Text className="text-base text-black dark:text-white">
        {me.isPending
          ? "Signing in…"
          : me.isError
            ? "Not signed in"
            : me.data.user.isGuest
              ? "Guest"
              : "Signed in"}
      </Text>
      <Text className="text-base text-neutral-600 dark:text-neutral-400">
        API: {health.isPending ? "checking…" : health.isError ? "unreachable" : health.data.status}
      </Text>
    </PlaceholderScreen>
  );
}
