import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { FileArchive } from 'phosphor-react-native';
import { PrimaryButton, Screen, ScreenHeader, SecondaryButton, TextButton, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { ApiError } from '@/src/api/client';
import type { ImportScope } from '@/src/api/teacher';
import { CourseLine } from '@/src/course/CourseLine';
import { pickImportFile, uploadImagesZip, type PickedFile } from '@/src/media/importFiles';
import { pickCsvText } from './pickCsv';
import { EMPTY_SCOPE, ScopePicker, toImportScope, type ScopeState } from './ScopePicker';
import type { CsvResult } from './parse';

export type ImportExtras = { scope?: ImportScope; bundleKey?: string };
export type ImportOutcome = string | { message: string; skipped?: string[] };

export type CsvImportProps<T> = {
  title: string;
  /** What the file holds, in one or two sentences. */
  intro: string;
  /** The headings, as the PM writes them. Matched by name, in any order. */
  columns: string[];
  example: string;
  parse: (text: string) => CsvResult<T>;
  /** Image file names a row refers to; they come from a ZIP chosen with the CSV (CR6, same as QBank). */
  imagesOf?: (row: T) => string[];
  /** Offer the scope (all subjects, some subjects, some chapters) before the upload (CR6). */
  scoped?: boolean;
  /** Saves the rows and returns a success message, with any rows the server skipped. */
  submit: (rows: T[], extras: ImportExtras) => Promise<ImportOutcome>;
  /** Hide the course line (Course Structure files name their course on every row). */
  noCourse?: boolean;
};

/** Pick the CSV (and the images ZIP), choose what it covers, see what was read, import, then see what was skipped. */
export function CsvImportScreen<T>({ title, intro, columns, example, parse, imagesOf, scoped, submit, noCourse }: CsvImportProps<T>) {
  const { color, type, space, radius } = useTheme();
  const { show } = useToast();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [zip, setZip] = useState<PickedFile | null>(null);
  const [scope, setScope] = useState<ScopeState>(EMPTY_SCOPE);
  const [problems, setProblems] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const parsed = useMemo(() => (file ? parse(file.text) : { rows: [] as T[], errors: [] }), [file, parse]);
  const named = useMemo(() => (imagesOf ? [...new Set(parsed.rows.flatMap(imagesOf).map((n) => n.trim()).filter(Boolean))] : []), [parsed.rows, imagesOf]);
  const chosenScope = scoped ? toImportScope(scope) : undefined;

  const choose = async () => {
    try {
      const f = await pickCsvText();
      if (f) {
        setFile(f);
        setProblems([]);
        setSkipped([]);
        setDone(null);
      }
    } catch (e) {
      show(e instanceof Error ? e.message : 'Couldn’t read that file.', 'error');
    }
  };
  const chooseZip = async () => {
    try {
      const z = await pickImportFile('zip');
      if (z) setZip(z);
    } catch {
      show('Couldn’t open that ZIP.', 'error');
    }
  };
  const run = async () => {
    setProblems([]);
    setSkipped([]);
    try {
      let bundleKey: string | undefined;
      if (zip && named.length > 0) {
        setBusy('Uploading images…');
        bundleKey = await uploadImagesZip(zip);
      }
      setBusy('Importing…');
      const out = await submit(parsed.rows, { scope: chosenScope ?? undefined, bundleKey });
      const msg = typeof out === 'string' ? out : out.message;
      const skip = typeof out === 'string' ? [] : out.skipped ?? [];
      setSkipped(skip);
      setDone(msg);
      show(skip.length ? `${msg}. ${skip.length} row${skip.length === 1 ? '' : 's'} skipped.` : msg, 'success');
    } catch (e) {
      const d = e instanceof ApiError ? (e.details as unknown) : null;
      setProblems(Array.isArray(d) ? (d as string[]) : [e instanceof Error ? e.message : 'The import failed. Nothing was saved.']);
      show('Nothing was saved. Fix the rows below and upload again.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const card = { backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.md, gap: space.xs } as const;
  const line = (p: string, i: number, tone: 'semantic/danger' | 'semantic/warning') => (
    <Text key={`${i}-${p}`} style={[type['type/caption'], { color: color(tone) }]}>{p}</Text>
  );
  return (
    <Screen>
      <ScreenHeader title={title} />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.md, paddingBottom: space['3xl'] }}>
        {noCourse ? null : <CourseLine />}
        <View style={card}>
          <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>{intro}</Text>
          <Text style={[type['type/overline'], { color: color('text/tertiary'), marginTop: space.xs }]}>HEADINGS (MATCHED BY NAME, ANY ORDER)</Text>
          <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]}>{columns.join(' | ')}</Text>
          <Text style={[type['type/caption'], { color: color('text/tertiary'), fontFamily: 'monospace' }]}>{example}</Text>
        </View>

        {scoped ? <ScopePicker value={scope} onChange={setScope} /> : null}

        <SecondaryButton label={file ? `Change CSV (${file.name})` : 'Choose CSV file'} onPress={choose} />
        {file ? (
          <Text style={[type['type/body-m-medium'], { color: color(parsed.errors.length ? 'semantic/warning' : 'text/primary') }]}>
            {parsed.rows.length} row{parsed.rows.length === 1 ? '' : 's'} read{parsed.errors.length ? `, ${parsed.errors.length} to fix` : ''}
          </Text>
        ) : null}
        {parsed.errors.slice(0, 40).map((p, i) => line(p, i, 'semantic/danger'))}

        {imagesOf ? (
          <View style={card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <FileArchive size={24} color={color('accent/default')} />
              <Text style={[type['type/h3'], { color: color('text/primary'), flex: 1 }]}>Images ZIP{named.length ? ` (${named.length} named in the file)` : ' (optional)'}</Text>
            </View>
            <Text style={[type['type/caption'], { color: color('text/secondary') }]}>Put the pictures in a ZIP, as for a QBank upload. The CSV refers to them by file name; a row whose image isn’t in the ZIP is skipped and listed.</Text>
            {zip ? (
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[type['type/body-m-medium'], { color: color('text/primary'), flex: 1 }]} numberOfLines={1}>{zip.name}</Text>
                <TextButton label="Remove" onPress={() => setZip(null)} />
              </View>
            ) : (
              <SecondaryButton label="Choose ZIP of images" onPress={() => void chooseZip()} />
            )}
            {named.length > 0 && !zip ? <Text style={[type['type/caption'], { color: color('semantic/warning') }]}>The file names {named.length} image{named.length === 1 ? '' : 's'}; choose the ZIP that holds them.</Text> : null}
          </View>
        ) : null}

        <PrimaryButton
          label={busy ?? (done ? 'Imported. Upload again' : 'Import')}
          onPress={() => void run()}
          loading={!!busy}
          disabled={!file || parsed.rows.length === 0 || parsed.errors.length > 0 || (named.length > 0 && !zip) || (scoped && !chosenScope) || !!busy}
        />
        {scoped && !chosenScope ? <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>Choose the subjects or chapters this file covers.</Text> : null}
        {done ? <Text style={[type['type/body-m'], { color: color('semantic/success') }]}>{done}</Text> : null}
        {skipped.length > 0 ? (
          <View style={card}>
            <Text style={[type['type/h3'], { color: color('text/primary') }]}>{skipped.length} row{skipped.length === 1 ? '' : 's'} skipped</Text>
            {skipped.slice(0, 100).map((p, i) => line(p, i, 'semantic/warning'))}
          </View>
        ) : null}
        {problems.slice(0, 100).map((p, i) => line(p, i, 'semantic/danger'))}
      </ScrollView>
    </Screen>
  );
}
