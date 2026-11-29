import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pulse, WarningCircle } from 'phosphor-react-native';
import { ConfirmDialog, EmptyState, RowButton, Screen, ScreenHeader, SkeletonBlock, TextButton, useToast } from '@/src/components';
import { TreeToolbar } from '@/src/screens/CurriculumTree';
import { useTheme } from '@/src/theme/ThemeProvider';
import { shadow } from '@/src/theme/elevation';
import { ApiError } from '@/src/api/client';
import { deletePulse, listTeacherPulse, type PulseItem } from '@/src/api/study';
import { useWorkingCourse } from '@/src/course/useWorkingCourse';
import { WorkingCourseBar } from '@/src/course/WorkingCourseBar';
import { useAuth } from '@/src/auth/AuthContext';
import { useRefetchOnFocus } from '@/src/queries/useRefetchOnFocus';
import { ROUTES } from '@/src/navigation/routes';
import { filterPulse, pulseSubjectChips } from './pulseFilter';

/**
 * CR7: the Pulse tab opens this list, laid out like the Flashcard list: working course, chips, search by title,
 * "Upload pulse by CSV", and one row per item. Tap a row to edit it. Delete (after a confirm) is Teacher panel only.
 * Pulse items have no review status (they go live when added), so the chips filter by subject.
 */
export function PulseList() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const { show } = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const courseId = useWorkingCourse().courseId ?? undefined;
  const [query, setQuery] = useState('');
  const [subject, setSubject] = useState('all');
  const [toDelete, setToDelete] = useState<PulseItem | null>(null);

  const list = useQuery({ queryKey: ['teacher-pulse', courseId], queryFn: () => listTeacherPulse(courseId), enabled: !!courseId });
  useRefetchOnFocus(() => void list.refetch());
  const items = useMemo(() => list.data ?? [], [list.data]);
  const chips = useMemo(() => pulseSubjectChips(items), [items]);
  // A subject chip whose last item was deleted falls back to All.
  const chosen = chips.some((c) => c.key === subject) ? subject : 'all';
  const shown = useMemo(() => filterPulse(items, { subjectId: chosen, query }), [items, chosen, query]);

  const routes = isAdmin ? ROUTES.admin : ROUTES.teacher;
  const openEditor = (id?: string) => router.push({ pathname: routes.pulseEdit, params: id ? { id } : {} } as Href);

  const remove = useMutation({
    mutationFn: (id: string) => deletePulse(id),
    onSuccess: (_r, id) => {
      setToDelete(null);
      qc.setQueryData<PulseItem[]>(['teacher-pulse', courseId], (old) => (old ?? []).filter((p) => p.id !== id));
      void qc.invalidateQueries({ queryKey: ['teacher-pulse'] });
      void qc.invalidateQueries({ queryKey: ['pulse'] });
      show('Pulse item deleted', 'success');
    },
    onError: (e) => show(e instanceof ApiError ? e.message : 'Couldn’t delete it.', 'error'),
  });

  return (
    <Screen>
      <ScreenHeader
        title="Pulse"
        right={
          <Pressable
            onPress={() => openEditor()}
            accessibilityRole="button"
            accessibilityLabel="New Pulse"
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space['2xs'], backgroundColor: pressed ? color('action/primary-pressed') : color('action/primary'), borderRadius: radius.pill, paddingHorizontal: space.sm, minHeight: 36 })}
          >
            <Plus size={18} color={color('action/on-primary')} weight="bold" />
            <Text style={[type['type/body-m-medium'], { color: color('action/on-primary') }]}>New Pulse</Text>
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.sm, paddingBottom: space['3xl'] }} keyboardShouldPersistTaps="handled">
        <WorkingCourseBar />
        <View style={{ alignItems: 'flex-start' }}>
          <TextButton label="Upload pulse by CSV" onPress={() => router.push(routes.pulseImport as Href)} />
        </View>
        <TreeToolbar query={query} onQuery={setQuery} placeholder="Search by title" chips={{ options: chips, value: chosen, onChange: setSubject }} />

        {!courseId ? (
          <EmptyState title="Choose a course" description="Pick the working course above to see its Pulse items." />
        ) : list.isPending ? (
          Array.from({ length: 4 }).map((_, i) => <SkeletonBlock key={i} height={64} radius={radius.md} />)
        ) : list.isError ? (
          <EmptyState
            icon={<WarningCircle size={32} color={color('semantic/danger')} weight="fill" />}
            title="Couldn’t load Pulse items"
            description="Check your connection and try again."
            action={<TextButton label="Retry" onPress={() => void list.refetch()} />}
          />
        ) : items.length === 0 ? (
          <EmptyState title="No Pulse items yet" description="Add one-minute revision items one at a time, or upload a CSV." action={<TextButton label="New Pulse" onPress={() => openEditor()} />} />
        ) : shown.length === 0 ? (
          <Text style={[type['type/body-m'], { color: color('text/secondary'), textAlign: 'center', marginTop: space.xl }]}>Nothing matches these filters.</Text>
        ) : (
          <>
            <Text style={[type['type/overline'], { color: color('text/tertiary') }]}>{shown.length} ITEM{shown.length === 1 ? '' : 'S'}</Text>
            {shown.map((p) => (
              <View key={p.id} style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', paddingRight: isAdmin ? 0 : space.sm }, shadow()]}>
                <Pressable
                  onPress={() => openEditor(p.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${p.title}. ${p.subject_name}, ${p.chapter_name}. Edit`}
                  style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', padding: space.sm, opacity: pressed ? 0.94 : 1 })}
                >
                  <View style={{ width: 40, height: 40, borderRadius: radius.sm, backgroundColor: color('accent/tint'), alignItems: 'center', justifyContent: 'center' }}>
                    <Pulse size={22} color={color('accent/default')} />
                  </View>
                  <View style={{ flex: 1, marginLeft: space.sm }}>
                    <Text style={[type['type/h3'], { color: color('text/primary') }]} numberOfLines={2}>{p.title}</Text>
                    <Text style={[type['type/caption'], { color: color('text/tertiary'), marginTop: 2 }]} numberOfLines={1}>
                      {p.subject_name} › {p.chapter_name}{p.topic_name ? ` › ${p.topic_name}` : ''}{p.media_id ? ' · image' : ''}
                    </Text>
                  </View>
                </Pressable>
                {isAdmin ? null : <RowButton label="Delete" tone="danger" accessibilityLabel={`Delete ${p.title}`} onPress={() => setToDelete(p)} />}
              </View>
            ))}
          </>
        )}
      </ScrollView>
      <ConfirmDialog
        visible={!!toDelete}
        title="Delete this Pulse item?"
        message={`“${toDelete?.title ?? ''}” is removed for students straight away. This can’t be undone.`}
        confirmLabel="Delete"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
        onCancel={() => setToDelete(null)}
      />
    </Screen>
  );
}
