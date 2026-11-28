import { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowsDownUp, CaretDown, CaretRight, PencilSimple, Plus, Trash } from 'phosphor-react-native';
import { BottomSheet, ErrorBanner, InputField, PrimaryButton, Screen, ScreenHeader, SkeletonBlock, StatusBadge, TextButton, useToast, type BadgeStatus } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { shadow } from '@/src/theme/elevation';
import { ApiError } from '@/src/api/client';
import { createTopic, getChapterContents, moveNode, renameTopic, type ChapterItem } from '@/src/api/structure';
import { deleteContent, deleteTest } from '@/src/api/teacher';
import { deleteDeck } from '@/src/api/flashcardsTeacher';
import { deletePulse } from '@/src/api/study';
import { updateChapter } from '@/src/api/admin';
import { useMediaUpload } from '@/src/media/useMediaUpload';
import { ROUTES } from '@/src/navigation/routes';
import { ActionsSheet, ContentSwitches, DangerConfirmSheet, DeleteNodeDialog, EditNodeSheet, MoreButton, ReorderButtons, swapped, type EditTarget, type NodeAction } from '@/src/structure/NodeSheets';

const BADGE: Record<string, { status: BadgeStatus; label: string }> = {
  draft: { status: 'draft', label: 'Draft' }, pending_review: { status: 'pending', label: 'In review' }, approved: { status: 'approved', label: 'Approved' },
  rejected: { status: 'rejected', label: 'Changes needed' }, published: { status: 'published', label: 'Live' },
};

type Section = 'videos' | 'qbank' | 'test_series' | 'pulse' | 'flashcards' | 'schema' | 'brain_hack';
const SECTIONS: { key: Section; label: string }[] = [
  { key: 'videos', label: 'Videos' }, { key: 'qbank', label: 'QBank' }, { key: 'test_series', label: 'Test Series' }, { key: 'pulse', label: 'Pulse' },
  { key: 'flashcards', label: 'Flashcard' }, { key: 'schema', label: 'Schema' }, { key: 'brain_hack', label: 'Brain Hack' },
];

/**
 * One chapter in Course Structure (CR-004 section 14): its topics (edit, delete, move, number in brackets), then
 * everything under it in the same order as everywhere else, each item with Edit and Delete.
 */
export default function ChapterStructureRoute() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const { show } = useToast();
  const qc = useQueryClient();
  const { id, path } = useLocalSearchParams<{ id?: string; path?: string }>();
  const key = ['admin', 'chapter-contents', id];
  const q = useQuery({ queryKey: key, queryFn: () => getChapterContents(String(id)), enabled: !!id });
  const [open, setOpen] = useState<Section | null>('videos');
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const [removingTopic, setRemovingTopic] = useState<EditTarget | null>(null);
  const [removingItem, setRemovingItem] = useState<{ section: Section; item: ChapterItem } | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const coverFor = useRef<string | null>(null);
  const cover = useMediaUpload('chapter_cover', {
    onReady: (it) => {
      if (!coverFor.current || !it.mediaId) return;
      updateChapter(coverFor.current, { cover_media_id: it.mediaId }).then(() => show('Cover saved.', 'success')).catch(() => show('Couldn’t save the cover.', 'error'));
    },
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'chapter-contents'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'curriculum'] });
    void qc.invalidateQueries({ queryKey: ['curriculum'] });
    void qc.invalidateQueries({ queryKey: ['schema'] });
  };
  const d = q.data;
  const topics = d?.topics ?? [];
  const [reorder, setReorder] = useState(false);
  const [menu, setMenu] = useState<{ title: string; actions: NodeAction[] } | null>(null);
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const moveTopic = (topicId: string, dir: 'up' | 'down') => {
    qc.setQueryData(key, (old: typeof d) => (old ? { ...old, topics: swapped(old.topics ?? [], topicId, dir) } : old));
    pending.current += 1;
    queue.current = queue.current
      .then(() => moveNode('topic', topicId, dir).then(() => undefined))
      .catch(() => show('Couldn’t move it. The list was reloaded.', 'error'))
      .finally(() => { pending.current -= 1; if (pending.current === 0) refresh(); });
  };

  const addTopic = async () => {
    if (!name.trim() || !id) return;
    setBusy(true);
    try {
      await createTopic(String(id), name.trim());
      refresh();
      setAdding(false);
      setName('');
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Couldn’t add the topic.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const removeItem = async () => {
    if (!removingItem) return;
    setBusy(true);
    const { section, item } = removingItem;
    try {
      if (section === 'videos') await deleteContent(item.id);
      else if (section === 'qbank' || section === 'test_series') await deleteTest(item.id);
      else if (section === 'pulse') await deletePulse(item.id);
      else if (section === 'flashcards') await deleteDeck(item.id);
      refresh();
      show('Deleted', 'success');
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Couldn’t delete it.', 'error');
    } finally {
      setBusy(false);
      setRemovingItem(null);
    }
  };
  const editItem = (section: Section, item: ChapterItem) => {
    const to: Record<Section, Href | null> = {
      videos: { pathname: ROUTES.teacher.contentPreview, params: { id: item.id, type: 'Video' } } as Href,
      qbank: { pathname: ROUTES.teacher.contentPreview, params: { id: item.id, type: 'Test' } } as Href,
      test_series: { pathname: ROUTES.teacher.contentPreview, params: { id: item.id, type: 'Test' } } as Href,
      pulse: ROUTES.admin.pulseItems as Href,
      flashcards: { pathname: ROUTES.teacher.flashcardDeck, params: { id: item.id } } as Href,
      schema: ROUTES.admin.schemaTopics as Href,
      brain_hack: null,
    };
    const h = to[section];
    if (h) router.push(h);
  };
  const itemsOf = (s: Section): ChapterItem[] => (!d ? [] : s === 'brain_hack' ? [] : (d[s] ?? []));

  return (
    <Screen>
      <ScreenHeader title={d?.chapter.name ?? 'Chapter'} subtitle={path} />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.sm, paddingBottom: space['3xl'] }}>
        {q.isPending ? <SkeletonBlock height={200} radius={radius.lg} /> : q.isError || !d ? <ErrorBanner onRetry={() => void q.refetch()} /> : (
          <>
            <View style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.md, padding: space.sm, gap: 2 }, shadow()]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
                <Text style={[type['type/overline'], { color: color('text/tertiary'), flex: 1 }]}>TOPICS ({topics.length})</Text>
                {topics.length > 1 ? (
                  <Pressable onPress={() => setReorder((r) => !r)} accessibilityRole="switch" accessibilityState={{ checked: reorder }}
                    style={({ pressed }) => ({ minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.sm, borderRadius: radius.pill, backgroundColor: reorder ? color('accent/default') : color('accent/tint'), opacity: pressed ? 0.9 : 1 })}>
                    <ArrowsDownUp size={16} color={reorder ? color('accent/on-accent') : color('accent/default')} weight="bold" />
                    <Text style={[type['type/caption'], { color: reorder ? color('accent/on-accent') : color('accent/default'), fontWeight: '600' }]}>{reorder ? 'Done' : 'Reorder'}</Text>
                  </Pressable>
                ) : null}
              </View>
              {topics.length === 0 ? <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>No topics yet.</Text> : null}
              {topics.map((t, i) => {
                const first = i === 0;
                const last = i === topics.length - 1;
                return (
                  <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: color('border/subtle') }}>
                    <Text style={[type['type/body-m-medium'], { color: color('text/primary'), flex: 1, paddingVertical: space.xs }]} numberOfLines={2}>{t.title}{t.detail ? ` (${t.detail})` : ''}</Text>
                    {reorder ? (
                      <ReorderButtons name={t.title} first={first} last={last} onMove={(dir) => moveTopic(t.id, dir)} />
                    ) : (
                      <MoreButton label={`More for ${t.title}`} onPress={() => setMenu({ title: `Topic: ${t.title}`, actions: [
                        { key: 'edit', label: 'Edit name and number', icon: PencilSimple, onPress: () => setEdit({ kind: 'topic', id: t.id, name: t.title, expected: t.detail ? Number(t.detail) : null }) },
                        { key: 'up', label: 'Move up', icon: ArrowUp, disabled: first, onPress: () => moveTopic(t.id, 'up') },
                        { key: 'down', label: 'Move down', icon: ArrowDown, disabled: last, onPress: () => moveTopic(t.id, 'down') },
                        { key: 'delete', label: 'Delete topic…', icon: Trash, danger: true, onPress: () => setRemovingTopic({ kind: 'topic', id: t.id, name: t.title }) },
                      ] })} />
                    )}
                  </View>
                );
              })}
              {!reorder ? (
                <Pressable onPress={() => { setName(''); setAdding(true); }} accessibilityRole="button" style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <Plus size={18} color={color('accent/default')} weight="bold" />
                  <Text style={[type['type/body-m-medium'], { color: color('accent/default') }]}>Add a topic</Text>
                </Pressable>
              ) : null}
            </View>

            {/* Show to students: QBank, Videos, Pulse, Flash Cards on or off for this chapter (CR additions A1) */}
            <View style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.md, paddingHorizontal: space.sm, paddingTop: space.sm }, shadow()]}>
              <Text style={[type['type/overline'], { color: color('text/tertiary') }]}>SHOW TO STUDENTS</Text>
              <ContentSwitches
                key={`${d.chapter.id}:${(d.chapter.hidden_types ?? []).join(',')}:${(d.subject_hidden ?? []).join(',')}`}
                kind="chapter"
                id={d.chapter.id}
                hidden={d.chapter.hidden_types ?? []}
                subjectHidden={d.subject_hidden ?? []}
                subjectName={d.subject_name}
                onChanged={refresh}
              />
            </View>

            {SECTIONS.map((sec) => {
              const list = itemsOf(sec.key);
              const isOpen = open === sec.key;
              return (
                <View key={sec.key} style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.md, overflow: 'hidden' }, shadow()]}>
                  <Pressable onPress={() => setOpen(isOpen ? null : sec.key)} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.sm }}>
                    {isOpen ? <CaretDown size={16} color={color('text/tertiary')} /> : <CaretRight size={16} color={color('text/tertiary')} />}
                    <Text style={[type['type/h3'], { color: color('text/primary'), flex: 1 }]}>{sec.label}</Text>
                    <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{sec.key === 'brain_hack' ? '' : list.length}</Text>
                  </Pressable>
                  {isOpen ? (
                    <View style={{ borderTopWidth: 1, borderTopColor: color('border/subtle'), padding: space.sm, gap: space['2xs'] }}>
                      {sec.key === 'brain_hack' ? (
                        <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>Brain Hacks belong to the whole course, not to a chapter. Manage them under New Brain Hack.</Text>
                      ) : list.length === 0 ? (
                        <Text style={[type['type/body-m'], { color: color('text/secondary') }]}>Nothing here yet.</Text>
                      ) : list.map((it) => {
                        const b = it.status ? BADGE[it.status] : undefined;
                        return (
                          <View key={it.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 44, backgroundColor: color('bg/sunken'), borderRadius: radius.sm, paddingLeft: space.sm }}>
                            <View style={{ flex: 1 }}>
                              <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]} numberOfLines={2}>{it.title}</Text>
                              {it.detail ? <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{it.detail}</Text> : null}
                            </View>
                            {b ? <StatusBadge status={b.status} label={b.label} /> : null}
                            <MoreButton label={`More for ${it.title}`} onPress={() => setMenu({ title: `${sec.label}: ${it.title}`, actions: [
                              { key: 'edit', label: 'Edit', icon: PencilSimple, onPress: () => editItem(sec.key, it) },
                              { key: 'delete', label: 'Delete…', icon: Trash, danger: true, onPress: () => (sec.key === 'schema' ? setRemovingTopic({ kind: 'topic', id: it.id, name: it.title }) : setRemovingItem({ section: sec.key, item: it })) },
                            ] })} />
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              );
            })}

            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <TextButton label="Set cover image" onPress={() => { coverFor.current = String(id); void cover.pickFromLibrary(false); }} />
              <TextButton label="Remove cover" onPress={() => updateChapter(String(id), { cover_media_id: '' }).then(() => show('Cover removed', 'success')).catch(() => show('Couldn’t remove it.', 'error'))} />
            </View>
          </>
        )}
      </ScrollView>
      <BottomSheet visible={adding} onClose={() => setAdding(false)} title="Add a topic" dismissable={!busy}>
        <View style={{ gap: space.md, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.lg }}>
          <InputField label="Topic name" value={name} onChangeText={setName} maxLength={120} />
          <PrimaryButton label="Add topic" onPress={addTopic} loading={busy} disabled={!name.trim()} />
        </View>
      </BottomSheet>
      <EditNodeSheet target={edit} onClose={() => setEdit(null)} onSaved={refresh} rename={(t, n) => renameTopic(t.id, n)} />
      <DeleteNodeDialog target={removingTopic} onClose={() => setRemovingTopic(null)} onDeleted={refresh} />
      <ActionsSheet title={menu?.title ?? null} actions={menu?.actions ?? []} onClose={() => setMenu(null)} />
      <DangerConfirmSheet
        visible={!!removingItem}
        title={`Delete “${removingItem?.item.title ?? ''}”?`}
        lines={['Students will no longer see it.']}
        confirmWord="delete"
        confirmLabel="Delete"
        busy={busy}
        onConfirm={() => void removeItem()}
        onClose={() => setRemovingItem(null)}
      />
    </Screen>
  );
}
