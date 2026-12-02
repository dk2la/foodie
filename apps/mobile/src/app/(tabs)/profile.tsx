import { Text } from "react-native";
import { PlaceholderScreen } from "@/components/placeholder-screen";
import { useApiHealth } from "@/lib/use-api-health";

export default function ProfileScreen() {
  const health = useApiHealth();

  return (
    <PlaceholderScreen title="Profile">
      <Text className="text-base text-neutral-600 dark:text-neutral-400">
        API: {health.isPending ? "checking…" : health.isError ? "unreachable" : health.data.status}
      </Text>
    </PlaceholderScreen>
  );
}
