import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { CaretLeft, Cards, ClipboardText, FileText, Lightbulb, Plus, PlayCircle, WarningCircle } from 'phosphor-react-native';
import { useSafeBack } from '@/src/navigation/useSafeBack';
import { BottomSheet, ConfirmDialog, EmptyState, RowButton, SegmentedControl, SkeletonBlock, StatusBadge, TextButton, type BadgeStatus, Screen, TAB_EDGES } from '@/src/components';
import { TreeToolbar } from '@/src/screens/CurriculumTree';
import { useTheme } from '@/src/theme/ThemeProvider';
import { ManageAllBanner } from '@/src/teacher/ManageAllBanner';
import { filterItems, STATUS_LABEL, type ItemStatus, type ItemType, type Segment, type TeacherItem } from '@/src/teacher/items';
import { useTeacherItems } from '@/src/teacher/useTeacherItems';
import { ROUTES } from '@/src/navigation/routes';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/src/api/client';
import { submitContentForReview, submitTestForReview } from '@/src/api/teacher';
import { submitBrainHack } from '@/src/api/discover';
import { deleteDeck, submitDeck } from '@/src/api/flashcardsTeacher';
import { bulkSummary, submitAll } from '@/src/teacher/bulkSubmit';
import { useToast } from '@/src/components';
import { shadow } from '@/src/theme/elevation';
import { useRefetchOnFocus } from '@/src/queries/useRefetchOnFocus';
import { useAuth } from '@/src/auth/AuthContext';
import { useWorkingCourse } from '@/src/course/useWorkingCourse';
import { WorkingCourseBar } from '@/src/course/WorkingCourseBar';

/**
 * The 8 content buttons, two rows of four, in the same order as the admin panel (CR-004 sections 16 and 18). Pulse,
 * Schema and Board Paper open their own screens; the others filter the list below.
 */
type Tab = { label: string; segment?: Segment; href?: Href; adminOnly?: boolean };
const TABS: Tab[] = [
  { label: 'Videos', segment: 'lessons' },
  { label: 'QBank', segment: 'qbank' },
  { label: 'Test Series', segment: 'series' },
  { label: 'Pulse', href: ROUTES.teacher.pulseItems },
  { label: 'Flashcard', segment: 'decks' },
  { label: 'Schema', href: ROUTES.teacher.schemaTopics },
  { label: 'Brain Hack', segment: 'hacks' },
  { label: 'Board Paper', href: ROUTES.admin.boardPapers, adminOnly: true },
];
const SEGMENTS: { key: Segment; label: string }[] = [
  { key: 'tests', label: 'Tests' }, { key: 'qbank', label: 'QBank' }, { key: 'series', label: 'Test Series' },
  { key: 'lessons', label: 'Videos' }, { key: 'hacks', label: 'Brain Hack' }, { key: 'decks', label: 'Flashcard' },
];

/** Tests hold two different things, so "+" asks which one. */
const TEST_CHOICES: { label: string; text: string; href: Href }[] = [
  { label: 'New exam', text: 'A timed test in NEET or school style, live or anytime', href: ROUTES.teacher.createExam },
  { label: 'New QBank', text: 'Practice questions for a chapter, from questions or a CSV', href: ROUTES.teacher.createTest },
];

const CREATE: Record<Segment, { label: string; href: Href }> = {
  tests: { label: 'New test', href: ROUTES.teacher.createExam },
  qbank: { label: 'New QBank', href: ROUTES.teacher.createTest },
  series: { label: 'New test', href: ROUTES.teacher.createExam },
  lessons: { label: 'New Videos', href: ROUTES.teacher.createContent },
  hacks: { label: 'New Brain Hack', href: ROUTES.teacher.createBrainHack },
  decks: { label: 'New Flashcard', href: ROUTES.teacher.flashcardDeck },
};

const EMPTY: Record<Segment, { title: string; text: string }> = {
  tests: { title: 'No tests yet', text: 'Create an exam (NEET or school style, live or anytime) or a QBank set from your own questions or a CSV.' },
  qbank: { title: 'No QBank sets yet', text: 'Create chapter practice from your own questions or a CSV.' },
  series: { title: 'No Test Series tests yet', text: 'Create an exam: NEET or school style, live or anytime.' },
  lessons: { title: 'No Videos yet', text: 'Upload a video lecture or a document for a chapter.' },
  hacks: { title: 'No Brain Hacks yet', text: 'Share a short, practical tip, or upload short videos.' },
  decks: { title: 'No Flashcards yet', text: 'Make quick-recall cards by hand or upload a CSV.' },
};

const STATUS_CHIPS: { key: ItemStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: STATUS_LABEL.draft },
  { key: 'pending', label: STATUS_LABEL.pending },
  { key: 'approved', label: STATUS_LABEL.approved },
  { key: 'published', label: STATUS_LABEL.published },
  { key: 'rejected', label: STATUS_LABEL.rejected },
];

const ICON: Record<ItemType, React.ComponentType<{ size: number; color: string }>> = {
  Test: ClipboardText,
  Video: PlayCircle,
  Document: FileText,
  'Brain Hack': Lightbulb,
  Deck: Cards,
};

/** Two rows of four buttons. */
function TabGrid({ active, onPick }: { active: Segment; onPick: (t: Tab) => void }) {
  const { color, type, space, radius } = useTheme();
  const { user } = useAuth();
  const tabs = TABS.filter((t) => !t.adminOnly || user?.role === 'admin');
  return (
    <View style={{ gap: space.xs }}>
      {[tabs.slice(0, 4), tabs.slice(4)].map((row, ri) => (
        <View key={ri} style={{ flexDirection: 'row', gap: space.xs }}>
          {row.map((t) => {
            const on = !!t.segment && t.segment === active;
            return (
              <Pressable key={t.label} onPress={() => onPick(t)} accessibilityRole="button" accessibilityState={{ selected: on }}
                style={{ flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: radius.md, backgroundColor: on ? color('accent/tint') : color('bg/surface'), borderWidth: 1, borderColor: on ? color('accent/default') : color('border/subtle') }}>
                <Text style={[type['type/caption'], { color: on ? color('accent/default') : color('text/primary'), fontWeight: '600', textAlign: 'center' }]} numberOfLines={2}>{t.label}</Text>
              </Pressable>
            );
          })}
          {row.length < 4 ? Array.from({ length: 4 - row.length }).map((_, i) => <View key={i} style={{ flex: 1 }} />) : null}
        </View>
      ))}
    </View>
  );
}

const BADGE: Record<ItemStatus, BadgeStatus> = { draft: 'draft', pending: 'pending', approved: 'approved', rejected: 'rejected', published: 'published' };

const isSegment = (v?: string): v is Segment => SEGMENTS.some((s) => s.key === v);
const isStatus = (v?: string): v is ItemStatus => STATUS_CHIPS.some((s) => s.key === v && v !== 'all');

/** Everything the teacher has made, one list at a time. The "+" always creates the kind you're looking at. */
/**
 * The Content hub. Teachers see it as their Content tab; admins open it as a normal screen (All content) so Back
 * returns to admin Home instead of dropping them into the teacher tab bar.
 */
export function ContentHome({ embedded = false }: { embedded?: boolean }) {
  const goBack = useSafeBack();
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ segment?: string; status?: string }>();

  const [segment, setSegment] = useState<Segment>(isSegment(params.segment) ? params.segment : 'lessons');
  const { courseId } = useWorkingCourse();
  const [status, setStatus] = useState<ItemStatus | 'all'>(isStatus(params.status) ? params.status : 'all');
  const [query, setQuery] = useState('');

  // Home links here with a segment and status already chosen.
  useEffect(() => {
    if (isSegment(params.segment)) setSegment(params.segment);
    setStatus(isStatus(params.status) ? params.status : 'all');
  }, [params.segment, params.status]);

  const itemsQuery = useTeacherItems();
  useRefetchOnFocus(() => itemsQuery.refetch());
  const items = itemsQuery.data;
  const shown = useMemo(() => (items ? filterItems(items, { segment, status, query, courseId }) : []), [items, segment, status, query, courseId]);

  const open = (item: TeacherItem) =>
    item.type === 'Deck'
      ? router.push({ pathname: ROUTES.teacher.flashcardDeck, params: { id: item.id } })
      : router.push({ pathname: ROUTES.teacher.contentPreview, params: { id: item.id, type: item.type } });

  const qc = useQueryClient();
  const { show } = useToast();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  // CR7: Delete on decks is for the Teacher panel only (admins open this hub as All content).
  const canDeleteDecks = !embedded && !isAdmin;
  const [deckToDelete, setDeckToDelete] = useState<TeacherItem | null>(null);
  const removeDeck = useMutation({
    mutationFn: (id: string) => deleteDeck(id),
    onSuccess: () => {
      setDeckToDelete(null);
      void qc.invalidateQueries({ queryKey: ['teacher'] });
      void qc.invalidateQueries({ queryKey: ['decks'] });
      void itemsQuery.refetch();
      show('Deck deleted', 'success');
    },
    onError: (e) => show(e instanceof ApiError ? e.message : 'Couldn’t delete the deck.', 'error'),
  });
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const drafts = shown.filter((i) => i.status === 'draft');
  const sendDrafts = async () => {
    setBulkBusy(true);
    const r = await submitAll(
      drafts,
      (i) => (i.type === 'Test' ? submitTestForReview(i.id) : i.type === 'Brain Hack' ? submitBrainHack(i.id) : i.type === 'Deck' ? submitDeck(i.id) : submitContentForReview(i.id)),
      (e) => (e instanceof ApiError ? e.message : 'Could not be sent'),
    );
    setBulkBusy(false);
    setBulkOpen(false);
    void qc.invalidateQueries({ queryKey: ['teacher'] });
    void itemsQuery.refetch();
    show(bulkSummary(r), r.failed.length ? 'error' : 'success');
  };
  const create = CREATE[segment];
  const [chooseOpen, setChooseOpen] = useState(false);
  const startCreate = () => (segment === 'tests' ? setChooseOpen(true) : router.push(create.href));
  const hasAny = (items ?? []).some((i) => filterItems([i], { segment, status: 'all', query: '', courseId }).length > 0);

  return (
    <Screen edges={embedded ? undefined : TAB_EDGES}>
      <View style={{ paddingHorizontal: space.md, marginTop: embedded ? space.sm : space.lg, flexDirection: 'row', alignItems: 'center' }}>
        {embedded ? (
          <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Back" style={{ minWidth: 44, minHeight: 44, justifyContent: 'center' }}>
            <CaretLeft size={24} color={color('text/primary')} />
          </Pressable>
        ) : null}
        <Text style={[type['type/h1'], { color: color('text/primary'), flex: 1 }]}>{embedded ? 'All content' : 'Content'}</Text>
        <Pressable
          onPress={startCreate}
          accessibilityRole="button"
          accessibilityLabel={create.label}
          style={({ pressed }) => [
            { flexDirection: 'row', alignItems: 'center', gap: space['2xs'], backgroundColor: pressed ? color('action/primary-pressed') : color('action/primary'), borderRadius: radius.pill, paddingHorizontal: space.sm, minHeight: 36 },
          ]}
        >
          <Plus size={18} color={color('action/on-primary')} weight="bold" />
          <Text style={[type['type/body-m-medium'], { color: color('action/on-primary') }]}>{create.label}</Text>
        </Pressable>
      </View>

      <View style={{ paddingHorizontal: space.md, marginTop: space.sm }}>
        <WorkingCourseBar />
      </View>
      <View style={{ paddingHorizontal: space.md, marginTop: space.sm }}>
        <TabGrid active={segment} onPick={(t) => { if (t.href) router.push(t.href); else if (t.segment) { setSegment(t.segment); setQuery(''); } }} />
      </View>
      <View style={{ paddingHorizontal: space.md, marginTop: space.xs, flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md }}>
        <TextButton label="Subject and chapter icons" onPress={() => router.push(ROUTES.teacher.structureIcons)} />
        <TextButton label="QBank CSV for many chapters" onPress={() => router.push(ROUTES.teacher.qbankImport)} />
      </View>
      <View style={{ paddingHorizontal: space.md, marginTop: space.md }}>
        <TreeToolbar
          query={query}
          onQuery={setQuery}
          placeholder="Search by title"
          chips={{ options: STATUS_CHIPS, value: status, onChange: (k) => setStatus(k as ItemStatus | 'all') }}
        />
      </View>
      {segment === 'series' ? (
        <View style={{ paddingHorizontal: space.md, marginTop: space.xs, alignItems: 'flex-start' }}>
          <TextButton label="Manage test series (groups of mocks)" onPress={() => router.push(ROUTES.teacher.series)} />
        </View>
      ) : segment === 'decks' ? (
        <View style={{ paddingHorizontal: space.md, marginTop: space.xs, alignItems: 'flex-start' }}>
          <TextButton label="Upload flashcards by CSV" onPress={() => router.push(isAdmin ? ROUTES.admin.flashcardImport : ROUTES.teacher.flashcardImport)} />
        </View>
      ) : null}
      <View style={{ paddingHorizontal: space.md, marginTop: space.sm }}>
        <ManageAllBanner />
      </View>


      {status === 'draft' && drafts.length >= 2 ? (
        <View style={{ paddingHorizontal: space.md, marginTop: space.sm, alignItems: 'flex-start' }}>
          <TextButton label={`Send all ${drafts.length} drafts for review`} onPress={() => setBulkOpen(true)} />
        </View>
      ) : null}
      <ConfirmDialog
        visible={bulkOpen}
        title={`Send ${drafts.length} drafts for review?`}
        message="Drafts that aren’t complete (for example a test with no questions) are skipped and listed."
        confirmLabel="Send"
        loading={bulkBusy}
        onConfirm={sendDrafts}
        onCancel={() => setBulkOpen(false)}
      />

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space['3xl'], gap: space.xs }}
        showsVerticalScrollIndicator={false}
      >
        {itemsQuery.isPending ? (
          Array.from({ length: 5 }).map((_, i) => <SkeletonBlock key={i} height={64} radius={radius.md} />)
        ) : itemsQuery.isError ? (
          <EmptyState
            icon={<WarningCircle size={32} color={color('semantic/danger')} weight="fill" />}
            title="Couldn't load your content"
            description="Couldn’t load your work. Check your connection and try again."
            action={<TextButton label="Retry" onPress={() => void itemsQuery.refetch()} />}
          />
        ) : !hasAny ? (
          <EmptyState title={EMPTY[segment].title} description={EMPTY[segment].text} action={<TextButton label={create.label} onPress={startCreate} />} />
        ) : shown.length === 0 ? (
          <Text style={[type['type/body-m'], { color: color('text/secondary'), textAlign: 'center', marginTop: space.xl }]}>Nothing matches these filters.</Text>
        ) : (
          shown.map((item) => {
            const Icon = ICON[item.type];
            const deletable = canDeleteDecks && item.type === 'Deck';
            return (
              <View key={item.id} style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', paddingRight: deletable ? space.sm : 0 }, shadow()]}>
                <Pressable
                  onPress={() => open(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.title}. ${STATUS_LABEL[item.status]}`}
                  style={({ pressed }) => [{ flex: 1, padding: space.sm, flexDirection: 'row', alignItems: 'center', opacity: pressed ? 0.94 : 1 }]}
                >
                  <View style={{ width: 40, height: 40, borderRadius: radius.sm, backgroundColor: color('accent/tint'), alignItems: 'center', justifyContent: 'center' }}>
                    <Icon size={22} color={color('accent/default')} />
                  </View>
                  <View style={{ flex: 1, marginLeft: space.sm }}>
                    <Text style={[type['type/h3'], { color: color('text/primary') }]} numberOfLines={2}>{item.title}</Text>
                    <Text style={[type['type/caption'], { color: color('text/tertiary'), marginTop: 2 }]} numberOfLines={1}>
                      {item.breadcrumb}{item.rating ? ` · ★ ${item.rating.avg.toFixed(1)} (${item.rating.count})` : ''}
                    </Text>
                  </View>
                  <StatusBadge status={BADGE[item.status]} label={STATUS_LABEL[item.status]} />
                </Pressable>
                {deletable ? <RowButton label="Delete" tone="danger" accessibilityLabel={`Delete ${item.title}`} onPress={() => setDeckToDelete(item)} /> : null}
              </View>
            );
          })
        )}
      </ScrollView>
      <ConfirmDialog
        visible={!!deckToDelete}
        title="Delete this deck and its cards?"
        message={`“${deckToDelete?.title ?? ''}” (${deckToDelete?.breadcrumb ?? ''}) is removed for everyone, with students’ progress on it. This can’t be undone.`}
        confirmLabel="Delete"
        tone="danger"
        loading={removeDeck.isPending}
        onConfirm={() => deckToDelete && removeDeck.mutate(deckToDelete.id)}
        onCancel={() => setDeckToDelete(null)}
      />
      <BottomSheet visible={chooseOpen} onClose={() => setChooseOpen(false)} title="New test">
        <View style={{ gap: space.xs }}>
          {TEST_CHOICES.map((o) => (
            <Pressable
              key={o.label}
              onPress={() => {
                setChooseOpen(false);
                router.push(o.href);
              }}
              accessibilityRole="button"
              style={({ pressed }) => [{ backgroundColor: color('bg/sunken'), borderRadius: radius.md, padding: space.sm, opacity: pressed ? 0.9 : 1 }]}
            >
              <Text style={[type['type/h3'], { color: color('text/primary') }]}>{o.label}</Text>
              <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{o.text}</Text>
            </Pressable>
          ))}
        </View>
      </BottomSheet>
    </Screen>
  );
}
