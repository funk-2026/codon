import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';

const MAX_CSV_BYTES = 10 * 1024 * 1024;

/** Opens the file picker (Files, Drive, Downloads…) for a CSV and returns its text, or null when cancelled. */
export async function pickCsvText(): Promise<{ name: string; text: string } | null> {
  const r = await DocumentPicker.getDocumentAsync({
    type: ['text/csv', 'text/comma-separated-values', 'application/csv', 'application/vnd.ms-excel', 'text/plain'],
    copyToCacheDirectory: true,
  });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  if (a.size && a.size > MAX_CSV_BYTES) throw new Error('That file is over 10 MB. Split it into smaller files.');
  const text = await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.UTF8 });
  return { name: a.name ?? 'file.csv', text };
}
