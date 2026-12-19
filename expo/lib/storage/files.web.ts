import AsyncStorage from "@react-native-async-storage/async-storage";

const key = (name: string) => `rezonance_hrv_record_${name}`;

export async function writeRecord(name: string, json: string): Promise<void> {
  await AsyncStorage.setItem(key(name), json);
}

export async function readRecord(name: string): Promise<string | null> {
  return AsyncStorage.getItem(key(name));
}

export async function deleteRecord(name: string): Promise<void> {
  await AsyncStorage.removeItem(key(name));
}
