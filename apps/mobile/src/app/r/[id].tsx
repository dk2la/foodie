import { Redirect, useLocalSearchParams } from "expo-router";

/**
 * A Recipe Link (`<site>/r/<id>`, ADR 0030) opened in the app as a universal link / App Link:
 * shows that Catalog Recipe's card.
 */
export default function RecipeLinkScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={{ pathname: "/catalog/[id]", params: { id } }} />;
}
