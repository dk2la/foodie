import Ionicons from "@expo/vector-icons/Ionicons";
import type { ShoppingListItem } from "@foodie/shared";
import { Pressable, Text } from "react-native";
import { useCheckShoppingItem } from "@/lib/shopping-list";

/**
 * A Shopping Item with its bought checkmark: tapping the row checks it off or back, also offline.
 * A bought item is dimmed and struck through.
 */
export function ShoppingItemRow({
  item,
  quantity,
  onLongPress,
}: {
  item: ShoppingListItem;
  /** The quantity as shown, e.g. "~350 g, ≈2 pcs". */
  quantity: string;
  onLongPress?: () => void;
}) {
  const check = useCheckShoppingItem();
  const done = item.bought ? "text-neutral-400 line-through dark:text-neutral-600" : "";
  return (
    <Pressable
      onPress={() => check(item.id, !item.bought)}
      onLongPress={onLongPress}
      accessibilityRole="checkbox"
      testID="shopping-item"
      accessibilityState={{ checked: item.bought }}
      accessibilityLabel={quantity ? `${item.name}, ${quantity}` : item.name}
      className="flex-row items-center gap-3 border-b border-neutral-200 py-3 dark:border-neutral-800"
    >
      <Ionicons
        name={item.bought ? "checkbox" : "square-outline"}
        size={22}
        color={item.bought ? "#22c55e" : "#737373"}
      />
      <Text className={`flex-1 text-base text-black dark:text-white ${done}`}>{item.name}</Text>
      <Text className={`text-base text-neutral-500 ${done}`}>{quantity}</Text>
    </Pressable>
  );
}
