import { requireOptionalNativeModule } from "expo";
import { File, Paths } from "expo-file-system";
import type * as SharingModule from "expo-sharing";

const Sharing: typeof SharingModule | null = requireOptionalNativeModule("ExpoSharing")
  ? require("expo-sharing")
  : null;

/** Hands a text file to the system share sheet. Returns false when sharing is not available on this phone. */
export async function shareTextFile(filename: string, content: string, mimeType: string): Promise<boolean> {
  if (!Sharing || !(await Sharing.isAvailableAsync())) return false;
  const file = new File(Paths.cache, filename);
  if (file.exists) file.delete();
  file.create({ intermediates: true, overwrite: true });
  await file.write(content);
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: filename });
  return true;
}
