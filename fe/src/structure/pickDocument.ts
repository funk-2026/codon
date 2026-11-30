import * as DocumentPicker from 'expo-document-picker';

/** Pick one file of the given types from Files / Drive. */
export async function pickDocument(types: string[]): Promise<{ name: string; size?: number; uri: string } | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple: false });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  return { name: a.name, size: a.size ?? undefined, uri: a.uri };
}
