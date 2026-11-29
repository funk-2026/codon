import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { presignMedia } from '@/src/api/media';
import { getPresignedUrl } from '@/src/api/uploads';
import { putFile } from './upload';

export type PickedFile = { name: string; size?: number; uri: string };

/** Pick a CSV or a ZIP from the phone (Files, Drive, …). */
export async function pickImportFile(kind: 'csv' | 'zip'): Promise<PickedFile | null> {
  const r = await DocumentPicker.getDocumentAsync({
    type: kind === 'csv' ? ['text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', 'text/plain'] : ['application/zip', 'application/x-zip-compressed'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  return { name: a.name, size: a.size ?? undefined, uri: a.uri };
}

/**
 * Upload the images ZIP the same way a QBank upload does (CR6: Pulse and Flashcards use it too). The server reads the
 * images out of it and matches them to rows by file name. Returns the bundle key.
 */
export async function uploadImagesZip(zip: PickedFile, onProgress?: (f: number) => void): Promise<string> {
  const bytes = zip.size ?? ((await FileSystem.getInfoAsync(zip.uri)) as { size?: number }).size ?? 0;
  const ps = await presignMedia({ purpose: 'import_bundle', file_name: zip.name, content_type: 'application/zip', bytes });
  await putFile(ps.upload_url, zip.uri, ps.headers, onProgress).promise;
  return ps.file_key;
}

/** Upload a CSV for a server-side import; returns its file key. */
export async function uploadCsvFile(csv: PickedFile): Promise<string> {
  const presign = await getPresignedUrl({ file_name: csv.name, content_type: 'text/csv', purpose: 'csv' });
  const blob = await (await fetch(csv.uri)).blob();
  const put = await fetch(presign.upload_url, { method: 'PUT', body: blob, headers: { 'Content-Type': 'text/csv' } });
  if (!put.ok) throw new Error(`The file could not be uploaded (${put.status}).`);
  return presign.file_key;
}
