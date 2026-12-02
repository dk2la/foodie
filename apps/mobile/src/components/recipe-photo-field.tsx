import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useTranslation } from "react-i18next";
import { Alert, View } from "react-native";
import { Button } from "@/components/form-fields";
import type { PhotoDraft } from "@/lib/recipe-photo";

const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ["images"],
  allowsEditing: true,
  aspect: [4, 3],
  quality: 0.85,
  // iOS hands over HEIC as is otherwise, which the API cannot decode; this gives JPEG.
  preferredAssetRepresentationMode:
    ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
};

/** The Recipe's photo in the form: take one, choose one from the library, or remove it. */
export function RecipePhotoField({
  value,
  onChange,
}: {
  value: PhotoDraft;
  onChange: (photo: PhotoDraft) => void;
}) {
  const { t } = useTranslation();

  async function pick(source: "camera" | "library") {
    if (source === "camera") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t("recipePhoto.cameraDenied"));
        return;
      }
    }
    const result =
      source === "camera"
        ? await ImagePicker.launchCameraAsync(PICKER_OPTIONS)
        : await ImagePicker.launchImageLibraryAsync(PICKER_OPTIONS);
    const asset = result.canceled ? null : result.assets[0];
    if (asset) onChange({ uri: asset.uri, mimeType: asset.mimeType ?? null, picked: true });
  }

  return (
    <View className="gap-2">
      {value ? (
        <Image
          source={{ uri: value.uri }}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={150}
          style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: 16 }}
          accessibilityLabel={t("recipePhoto.label")}
        />
      ) : null}
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Button
            variant="secondary"
            title={t("recipePhoto.takePhoto")}
            onPress={() => void pick("camera")}
          />
        </View>
        <View className="flex-1">
          <Button
            variant="secondary"
            title={t("recipePhoto.chooseFromLibrary")}
            onPress={() => void pick("library")}
          />
        </View>
      </View>
      {value ? (
        <Button
          variant="destructive"
          title={t("recipePhoto.remove")}
          onPress={() => onChange(null)}
        />
      ) : null}
    </View>
  );
}
