// Measurements are large (hundreds of kB of raw RR data each), so on the phone each one is its own file:
// Android's key-value storage caps a single value at about 2 MB and the whole store at 6 MB.
import { Directory, File, Paths } from "expo-file-system";

const dir = () => new Directory(Paths.document, "mereni");

function fileFor(name: string): File {
  const d = dir();
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return new File(d, `${name}.json`);
}

export async function writeRecord(name: string, json: string): Promise<void> {
  const file = fileFor(name);
  if (!file.exists) file.create({ intermediates: true, overwrite: true });
  await file.write(json);
}

export async function readRecord(name: string): Promise<string | null> {
  const file = fileFor(name);
  if (!file.exists) return null;
  return file.text();
}

export async function deleteRecord(name: string): Promise<void> {
  const file = fileFor(name);
  if (file.exists) file.delete();
}
