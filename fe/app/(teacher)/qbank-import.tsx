import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FileArchive, FileCsv } from 'phosphor-react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { PrimaryButton, Screen, ScreenHeader, SecondaryButton, TextButton, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { ApiError } from '@/src/api/client';
import { getCSVTemplate, importScopedQBank, type CSVTemplate } from '@/src/api/teacher';
import { CourseLine } from '@/src/course/CourseLine';
import { useWorkingCourse } from '@/src/course/useWorkingCourse';
import { EMPTY_SCOPE, ScopePicker, toImportScope, type ScopeState } from '@/src/csv/ScopePicker';
import { pickImportFile, uploadCsvFile, uploadImagesZip, type PickedFile } from '@/src/media/importFiles';
import { ROUTES } from '@/src/navigation/routes';

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/**
 * QBank CSV for many chapters at once (CR6). Choose the scope, pick one CSV (and a ZIP of images); every row is filed
 * by its Subject, Chapter and Topic into that chapter's QBank module. The file is checked first, then imported.
 */
export default function QBankScopedImportRoute() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const { show } = useToast();
  const { courseId } = useWorkingCourse();
  const [scope, setScope] = useState<ScopeState>(EMPTY_SCOPE);
  const [csv, setCsv] = useState<PickedFile | null>(null);
  const [zip, setZip] = useState<PickedFile | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [template, setTemplate] = useState<CSVTemplate | null>(null);
  useEffect(() => {
    getCSVTemplate(2).then(setTemplate).catch(() => {});
  }, []);
  const chosen = toImportScope(scope);

  const pick = async (kind: 'csv' | 'zip') => {
    try {
      const f = await pickImportFile(kind);
      if (f) (kind === 'csv' ? setCsv : setZip)(f);
    } catch {
      show('Couldn’t open that file.', 'error');
    }
  };
  const downloadTemplate = async () => {
    try {
      if (!template || !FileSystem.cacheDirectory) return show('Template isn’t available right now. Try again.', 'error');
      const uri = `${FileSystem.cacheDirectory}qbank-template.csv`;
      await FileSystem.writeAsStringAsync(uri, `${template.header}\n${template.example_row.map(csvCell).join(',')}\n`);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' });
    } catch {
      show('Couldn’t create the template.', 'error');
    }
  };
  const start = async () => {
    if (!csv || !courseId || !chosen) return;
    try {
      let bundleKey: string | undefined;
      if (zip) {
        setBusy('Uploading images…');
        bundleKey = await uploadImagesZip(zip);
      }
      setBusy('Uploading file…');
      const fileKey = await uploadCsvFile(csv);
      setBusy('Checking…');
      const r = await importScopedQBank({ course_id: courseId, scope: chosen, file_key: fileKey, bundle_key: bundleKey, mode: 'validate' });
      router.push({ pathname: ROUTES.teacher.csvImportReport, params: { batchId: r.batch_id } });
    } catch (e) {
      show(e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Couldn’t start the upload. Try again.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const card = { backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.md, gap: space.xs } as const;
  const fileRow = (f: PickedFile | null, kind: 'csv' | 'zip') => (
    <View style={card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        {kind === 'csv' ? <FileCsv size={24} color={color('accent/default')} /> : <FileArchive size={24} color={color('accent/default')} />}
        <Text style={[type['type/h3'], { color: color('text/primary'), flex: 1 }]}>{kind === 'csv' ? 'Questions CSV' : 'Images ZIP (optional)'}</Text>
      </View>
      {f ? (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={[type['type/body-m-medium'], { color: color('text/primary'), flex: 1 }]} numberOfLines={1}>{f.name}</Text>
          <TextButton label="Remove" onPress={() => (kind === 'csv' ? setCsv : setZip)(null)} />
        </View>
      ) : (
        <SecondaryButton label={kind === 'csv' ? 'Choose CSV' : 'Choose ZIP of images'} onPress={() => void pick(kind)} />
      )}
    </View>
  );

  return (
    <Screen>
      <ScreenHeader title="QBank: upload for many chapters" />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.md, paddingBottom: space['3xl'] }}>
        <CourseLine />
        <View style={card}>
          <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>
            One CSV can hold every subject and chapter. Each row must fill Subject and Chapter (and Topic if you use topics); it goes into that chapter’s QBank. A chapter with no QBank gets one. If a chapter’s QBank is already live, a teacher’s questions go into a new draft for review; an admin’s are added to it directly.
          </Text>
          <TextButton label="Download template (CSV)" onPress={() => void downloadTemplate()} style={{ alignSelf: 'flex-start' }} />
        </View>
        <ScopePicker value={scope} onChange={setScope} />
        {fileRow(csv, 'csv')}
        {fileRow(zip, 'zip')}
        <PrimaryButton label={busy ?? 'Check the file'} onPress={() => void start()} loading={!!busy} disabled={!csv || !chosen || !courseId || !!busy} />
        <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>Nothing is saved until you confirm on the next screen. Rows outside your choice, or not found in the course, are listed there.</Text>
      </ScrollView>
    </Screen>
  );
}
