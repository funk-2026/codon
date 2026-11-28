import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { PrimaryButton, Screen, ScreenHeader, SecondaryButton, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { ApiError } from '@/src/api/client';
import { useMediaUpload } from '@/src/media/useMediaUpload';
import type { MediaPurpose } from '@/src/api/media';
import { WorkingCourseBar } from '@/src/course/WorkingCourseBar';
import { pickCsvText } from './pickCsv';
import type { CsvResult } from './parse';

export type CsvImportProps<T> = {
  title: string;
  /** What the file holds, in one or two sentences. */
  intro: string;
  /** The headings, in order, as the PM writes them. */
  columns: string[];
  example: string;
  parse: (text: string) => CsvResult<T>;
  /** Rows whose image column names a file; the admin then picks those images. */
  imageOf?: (row: T) => string;
  imagePurpose?: MediaPurpose;
  /** Saves the rows (with image file name → media id) and returns a success message. */
  submit: (rows: T[], images: Record<string, string>) => Promise<string>;
  /** Hide the working-course bar (Course Structure files name their course on every row). */
  noCourse?: boolean;
};

const base = (n: string) => n.trim().toLowerCase().split('/').pop() ?? '';

/** Pick the CSV, see what was read and what needs fixing, add the images it names, import. */
export function CsvImportScreen<T>({ title, intro, columns, example, parse, imageOf, imagePurpose, submit, noCourse }: CsvImportProps<T>) {
  const { color, type, space, radius } = useTheme();
  const { show } = useToast();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const parsed = useMemo(() => (file ? parse(file.text) : { rows: [] as T[], errors: [] }), [file, parse]);
  const uploads = useMediaUpload(imagePurpose ?? 'pulse_image');
  const wanted = useMemo(() => (imageOf ? [...new Set(parsed.rows.map(imageOf).filter(Boolean).map(base))] : []), [parsed.rows, imageOf]);
  const ready: Record<string, string> = {};
  for (const it of uploads.items) {
    const n = base(it.source.fileName ?? '');
    if (it.stage === 'ready' && it.mediaId && n) ready[n] = it.mediaId;
  }
  const missingImages = wanted.filter((n) => !ready[n]);
  const uploading = uploads.items.some((i) => i.stage !== 'ready' && i.stage !== 'failed');

  const choose = async () => {
    try {
      const f = await pickCsvText();
      if (f) {
        setFile(f);
        setProblems([]);
        setDone(null);
      }
    } catch (e) {
      show(e instanceof Error ? e.message : 'Couldn’t read that file.', 'error');
    }
  };
  const run = async () => {
    setBusy(true);
    setProblems([]);
    try {
      const msg = await submit(parsed.rows, ready);
      setDone(msg);
      show(msg, 'success');
    } catch (e) {
      const d = e instanceof ApiError ? (e.details as unknown) : null;
      setProblems(Array.isArray(d) ? (d as string[]) : [e instanceof Error ? e.message : 'The import failed. Nothing was saved.']);
      show('Nothing was saved. Fix the rows below and upload again.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const card = { backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.md, gap: space.xs } as const;
  return (
    <Screen>
      <ScreenHeader title={title} />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.md, paddingBottom: space['3xl'] }}>
        {noCourse ? null : <WorkingCourseBar hint="The file is imported into this course." />}
        <View style={card}>
          <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>{intro}</Text>
          <Text style={[type['type/overline'], { color: color('text/tertiary'), marginTop: space.xs }]}>HEADINGS, IN THIS ORDER</Text>
          <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]}>{columns.join(' | ')}</Text>
          <Text style={[type['type/caption'], { color: color('text/tertiary'), fontFamily: 'monospace' }]}>{example}</Text>
        </View>

        <SecondaryButton label={file ? `Change file (${file.name})` : 'Choose CSV file'} onPress={choose} />
        {file ? (
          <Text style={[type['type/body-m-medium'], { color: color(parsed.errors.length ? 'semantic/warning' : 'text/primary') }]}>
            {parsed.rows.length} row{parsed.rows.length === 1 ? '' : 's'} read{parsed.errors.length ? `, ${parsed.errors.length} to fix` : ''}
          </Text>
        ) : null}
        {[...parsed.errors, ...problems].slice(0, 40).map((p, i) => (
          <Text key={`${i}-${p}`} style={[type['type/caption'], { color: color('semantic/danger') }]}>{p}</Text>
        ))}

        {wanted.length > 0 ? (
          <View style={card}>
            <Text style={[type['type/h3'], { color: color('text/primary') }]}>Images ({wanted.length - missingImages.length} of {wanted.length})</Text>
            <Text style={[type['type/caption'], { color: color('text/secondary') }]}>The file names these images. Choose them from your phone; they are matched by file name.</Text>
            {missingImages.slice(0, 12).map((n) => <Text key={n} style={[type['type/caption'], { color: color('semantic/warning') }]}>Still needed: {n}</Text>)}
            {uploads.items.filter((i) => i.stage === 'failed').map((i) => (
              <Text key={i.key} style={[type['type/caption'], { color: color('semantic/danger') }]}>{i.source.fileName ?? 'An image'}: {i.error?.message ?? 'failed'}</Text>
            ))}
            <SecondaryButton label="Choose images" onPress={() => void uploads.pickFromLibrary(true)} />
          </View>
        ) : null}

        <PrimaryButton
          label={done ? 'Imported. Upload again' : 'Import'}
          onPress={run}
          loading={busy}
          disabled={!file || parsed.rows.length === 0 || parsed.errors.length > 0 || missingImages.length > 0 || uploading}
        />
        {done ? <Text style={[type['type/body-m'], { color: color('semantic/success') }]}>{done}</Text> : null}
      </ScrollView>
    </Screen>
  );
}
