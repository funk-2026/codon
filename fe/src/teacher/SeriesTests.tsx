import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BottomSheet, Chip, ConfirmDialog, InputField, PrimaryButton, RowButton, SelectField, SkeletonBlock, TextButton, useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { ApiError } from '@/src/api/client';
import { adminDeleteSeriesTest, adminListSeriesTests, adminUpdateSeriesTest, type SeriesRow, type SeriesTest } from '@/src/api/exams';
import { normalizeStatus, STATUS_LABEL } from './items';
import { filterSeriesTests, kindFor, SERIES_TYPE_LABEL, SERIES_TYPES, seriesTypeOf, whyNot, type SeriesType } from './seriesTestTypes';

type Chosen = SeriesType | 'all';
const CHIPS: { key: Chosen; label: string }[] = [{ key: 'all', label: 'All' }, ...SERIES_TYPES.map((t) => ({ key: t.key, label: t.chip }))];

/**
 * CR7 (Admin panel only): every Test Series test of the working course under Create series, with a type filter,
 * Edit (name, type, series) and Delete. Deleting removes that test only; its series stays, and the chip stays put.
 */
export function SeriesTests({ courseId, series }: { courseId: string; series: SeriesRow[] }) {
  const { color, type, space, radius } = useTheme();
  const { show } = useToast();
  const qc = useQueryClient();
  const key = ['admin', 'series-tests', courseId];
  const list = useQuery({ queryKey: key, queryFn: () => adminListSeriesTests(courseId) });
  const [chip, setChip] = useState<Chosen>('all');
  const [editing, setEditing] = useState<SeriesTest | null>(null);
  const [toDelete, setToDelete] = useState<SeriesTest | null>(null);
  const shown = useMemo(() => filterSeriesTests(list.data ?? [], chip), [list.data, chip]);
  const seriesTitle = useMemo(() => new Map(series.map((s) => [s.id, s.title])), [series]);

  const remove = useMutation({
    mutationFn: (id: string) => adminDeleteSeriesTest(id),
    onSuccess: (_r, id) => {
      setToDelete(null);
      // Gone from the list at once; the chosen chip is local state, so it stays.
      qc.setQueryData<SeriesTest[]>(key, (old) => (old ?? []).filter((t) => t.id !== id));
      void qc.invalidateQueries({ queryKey: ['teacher'] });
      void qc.invalidateQueries({ queryKey: ['exams'] });
      show('Test deleted', 'success');
    },
    onError: (e) => show(e instanceof ApiError ? e.message : 'Couldn’t delete the test.', 'error'),
  });

  return (
    <View style={{ gap: space.sm }}>
      <Text style={[type['type/overline'], { color: color('text/tertiary'), marginTop: space.sm }]}>TESTS IN THIS COURSE</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        {CHIPS.map((c) => <Chip key={c.key} size="sm" label={c.label} selected={chip === c.key} onPress={() => setChip(c.key)} />)}
      </View>
      {list.isPending ? (
        <SkeletonBlock height={72} radius={radius.md} />
      ) : list.isError ? (
        <View style={{ alignItems: 'flex-start' }}>
          <Text style={[type['type/body-m'], { color: color('semantic/danger') }]}>Couldn’t load the tests.</Text>
          <TextButton label="Retry" onPress={() => void list.refetch()} />
        </View>
      ) : shown.length === 0 ? (
        <Text style={[type['type/body-m'], { color: color('text/secondary'), textAlign: 'center', marginVertical: space.lg }]}>No tests</Text>
      ) : (
        shown.map((t) => {
          const inSeries = t.series_id ? seriesTitle.get(t.series_id) ?? t.series_title ?? 'A series' : 'No series';
          const status = normalizeStatus(t.status);
          return (
            <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: color('bg/surface'), borderRadius: radius.md, padding: space.sm }}>
              <View style={{ flex: 1 }}>
                <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]} numberOfLines={2}>{t.title}</Text>
                <Text style={[type['type/caption'], { color: color('text/tertiary') }]} numberOfLines={2}>
                  {SERIES_TYPE_LABEL[seriesTypeOf(t.kind)]} | {inSeries}{status !== 'published' ? ` · ${STATUS_LABEL[status]}` : ''}
                </Text>
              </View>
              <RowButton label="Edit" accessibilityLabel={`Edit ${t.title}`} onPress={() => setEditing(t)} />
              <RowButton label="Delete" tone="danger" accessibilityLabel={`Delete ${t.title}`} onPress={() => setToDelete(t)} />
            </View>
          );
        })
      )}

      <BottomSheet visible={!!editing} onClose={() => setEditing(null)} title="Edit test">
        {editing ? <EditTest key={editing.id} test={editing} series={series} courseId={courseId} onDone={() => setEditing(null)} /> : null}
      </BottomSheet>
      <ConfirmDialog
        visible={!!toDelete}
        title="Delete this test?"
        message={`${toDelete?.title ?? ''} will be removed.${toDelete?.attempts ? ` Its ${toDelete.attempts} student attempt${toDelete.attempts === 1 ? '' : 's'} and results go with it.` : ''} The series stays.`}
        confirmLabel="Delete"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
        onCancel={() => setToDelete(null)}
      />
    </View>
  );
}

/** Name, type and series of one test. Save updates the row; Cancel discards the changes. */
function EditTest({ test, series, courseId, onDone }: { test: SeriesTest; series: SeriesRow[]; courseId: string; onDone: () => void }) {
  const { color, type, space } = useTheme();
  const { show } = useToast();
  const qc = useQueryClient();
  const [title, setTitle] = useState(test.title);
  const [kind, setKind] = useState<SeriesType>(seriesTypeOf(test.kind));
  const [seriesId, setSeriesId] = useState<string | undefined>(test.series_id);
  const blocked = SERIES_TYPES.map((t) => ({ ...t, why: seriesTypeOf(test.kind) === t.key ? null : whyNot(test, t.key) }));
  const hint = blocked.find((b) => b.why)?.why;

  const save = useMutation({
    mutationFn: () => adminUpdateSeriesTest(test.id, { title: title.trim(), kind: kindFor(test, kind), series_id: seriesId ?? '' }),
    onSuccess: (row) => {
      qc.setQueryData<SeriesTest[]>(['admin', 'series-tests', courseId], (old) => (old ?? []).map((t) => (t.id === row.id ? row : t)));
      void qc.invalidateQueries({ queryKey: ['teacher'] });
      void qc.invalidateQueries({ queryKey: ['exams'] });
      show('Test updated', 'success');
      onDone();
    },
    onError: (e) => show(e instanceof ApiError ? e.message : 'Couldn’t save the test.', 'error'),
  });

  return (
    <View style={{ gap: space.md }}>
      <InputField label="Test name" value={title} onChangeText={setTitle} maxLength={200} />
      <View style={{ gap: space.xs }}>
        <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]}>Type</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {blocked.map((t) => (
            <Chip key={t.key} size="sm" label={t.label} selected={kind === t.key} onPress={t.why ? () => show(t.why!, 'error') : () => setKind(t.key)} />
          ))}
        </View>
        {hint ? <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{hint}</Text> : null}
      </View>
      <SelectField
        label="Series"
        value={seriesId}
        allowClear
        placeholder="No series"
        options={series.map((s) => ({ value: s.id, label: s.title }))}
        onChange={setSeriesId}
      />
      <PrimaryButton label="Save" onPress={() => save.mutate()} loading={save.isPending} disabled={!title.trim()} />
      <TextButton label="Cancel" onPress={onDone} />
    </View>
  );
}
