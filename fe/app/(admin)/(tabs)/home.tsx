import { Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Broadcast, Cards, CaretRight, FilePdf, ListChecks, Pulse, TreeStructure, UsersThree, ChartBar, ChatCircleText, ClockCounterClockwise, FolderOpen, GearSix, HandHeart, Megaphone, ShieldCheck, Tag, Timer, VideoCamera } from 'phosphor-react-native';
import { WorkingCourseBar } from '@/src/course/WorkingCourseBar';
import { ErrorBanner, Screen, SkeletonBlock, TAB_EDGES } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useAdminSummary } from '@/src/queries/admin';
import { totalWaiting, useAdminInbox } from '@/src/admin/useAdminInbox';
import { listFeedback } from '@/src/api/adminOps';
import { useRefetchOnFocus } from '@/src/queries/useRefetchOnFocus';
import { ROUTES } from '@/src/navigation/routes';
import { shadow } from '@/src/theme/elevation';

type Tool = { key?: 'feedback'; label: string; text: string; Icon: typeof GearSix; href: Href };
/**
 * Two sections only (CR-004 section 16). Section 1: Course Structure, then the content teachers also make, in the one
 * order used everywhere (Videos, QBank, Test Series, Pulse, Flashcard, Schema, Brain Hack, Board Paper). Section 2:
 * everything else. Labels follow the renames in section 19.
 */
const GROUPS: { title: string; tools: Tool[] }[] = [
  {
    title: 'COURSE AND CONTENT (same tools teachers use)',
    tools: [
      { label: 'Course Structure', text: 'Subjects, chapters, topics; edit, delete, move, import CSV', Icon: TreeStructure, href: ROUTES.admin.courseStructure },
      { label: 'New Videos', text: 'Upload a video lecture with its PDF and timestamps', Icon: VideoCamera, href: ROUTES.teacher.createContent },
      { label: 'New QBank', text: 'Chapter practice from questions or a CSV', Icon: ListChecks, href: ROUTES.teacher.createTest },
      { label: 'QBank CSV, many chapters', text: 'One file for all subjects, some subjects or some chapters', Icon: ListChecks, href: ROUTES.teacher.qbankImport },
      { label: 'Test Series', text: 'Series of mocks, and every test: filter, edit or delete', Icon: FolderOpen, href: ROUTES.admin.series },
      { label: 'Pulse', text: 'One-minute revision items: see the list, add one or upload a CSV', Icon: Pulse, href: ROUTES.admin.pulseItems },
      { label: 'New Flashcard', text: 'Cards for a chapter; add by hand or upload a CSV', Icon: Cards, href: ROUTES.teacher.flashcardDeck },
      { label: 'New Schema', text: 'Topics, years and questions asked; upload a CSV', Icon: ChartBar, href: ROUTES.admin.schemaTopics },
      { label: 'New Brain Hack', text: 'An article or short videos', Icon: HandHeart, href: ROUTES.teacher.createBrainHack },
      { label: 'Board Question Paper', text: 'Boards, subjects and many PDFs at once', Icon: FilePdf, href: ROUTES.admin.boardPapers },
    ],
  },
  {
    title: 'EVERYTHING ELSE',
    tools: [
      { label: 'New exam', text: 'Grand, Mini or Subject-wise test; live or anytime; in a series', Icon: Timer, href: ROUTES.teacher.createExam },
      { label: 'Wellness articles', text: 'Write what students read in Support', Icon: HandHeart, href: ROUTES.admin.wellness },
      { label: 'Live content', text: 'Pull something back with a reason', Icon: ShieldCheck, href: ROUTES.admin.liveContent },
      { label: 'Home banners', text: 'Image, YouTube link and "Live on" time', Icon: Megaphone, href: ROUTES.admin.homeUpdates },
      { label: 'Home message', text: 'The note with a photo on Home', Icon: HandHeart, href: ROUTES.admin.homeMessage },
      { label: 'Documents', text: 'Guides, help files, Schema PDF', Icon: FilePdf, href: ROUTES.admin.referenceDocs },
      { label: 'Tags and topics', text: 'Create, merge and browse', Icon: Tag, href: ROUTES.admin.taxonomy },
      { label: 'Exams', text: 'Live tests: extend, results time, recompute scores', Icon: Timer, href: ROUTES.admin.exams },
      { label: 'Faculty', text: 'The roster under Our team', Icon: UsersThree, href: ROUTES.admin.faculty },
      { label: 'Announcement', text: 'Message every student or teacher', Icon: Broadcast, href: ROUTES.admin.announcements },
      { label: 'Platform settings', text: 'Verification and custom tests', Icon: GearSix, href: ROUTES.admin.platformSettings },
      { key: 'feedback', label: 'User feedback', text: 'What people sent through Give feedback', Icon: ChatCircleText, href: ROUTES.admin.feedback },
      { label: 'Analytics', text: 'How the platform is used', Icon: ChartBar, href: ROUTES.admin.analyticsOverview },
      { label: 'Audit log', text: 'Who changed what', Icon: ClockCounterClockwise, href: ROUTES.admin.auditLog },
      { label: 'All content and QBank', text: 'Everything every teacher made, to edit or remove', Icon: ShieldCheck, href: ROUTES.admin.allContent },
    ],
  },
];

/** Home shows the state of the platform and opens things; the numbers are buttons. */
export default function AdminHomeRoute() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const summaryQuery = useAdminSummary();
  const inbox = useAdminInbox();
  useRefetchOnFocus(() => void Promise.all([summaryQuery.refetch(), inbox.refetch()]));

  const newFeedback = useQuery({ queryKey: ['admin', 'feedback', 'new-count'], queryFn: () => listFeedback({ status: 'new', limit: 20 }), retry: false });
  const feedbackCount = newFeedback.data?.items.length ?? 0;
  const loading = summaryQuery.isPending;
  const waiting = totalWaiting(inbox.data);

  const stats: { label: string; value: string; warn?: boolean; onPress: () => void }[] = [
    { label: 'Users', value: String(summaryQuery.data?.total_users ?? 0), onPress: () => router.push(ROUTES.admin.users) },
    { label: 'Active plans', value: String(summaryQuery.data?.active_subscriptions ?? 0), onPress: () => router.push(ROUTES.admin.payments) },
    { label: 'Waiting on you', value: String(waiting), warn: waiting > 0, onPress: () => router.push(ROUTES.admin.review) },
  ];

  return (
    <Screen edges={TAB_EDGES}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.md, paddingBottom: space['3xl'] }} showsVerticalScrollIndicator={false}>
        <View style={{ marginTop: space.lg }}>
          <Text style={[type['type/h1'], { color: color('text/primary') }]}>Admin</Text>
          <Text style={[type['type/body-m'], { color: color('text/secondary'), marginTop: space['2xs'], minHeight: 22 }]}>
            {waiting > 0 ? `${waiting} item${waiting === 1 ? '' : 's'} waiting for review` : loading ? ' ' : 'Nothing is waiting for review'}
          </Text>
        </View>

        <View style={{ marginTop: space.md }}>
          <WorkingCourseBar hint="Every upload defaults to this course." />
        </View>

        {summaryQuery.isError ? (
          <View style={{ marginTop: space.md }}>
            <ErrorBanner onRetry={() => void summaryQuery.refetch()} />
          </View>
        ) : null}

        <View style={{ flexDirection: 'row', gap: space.xs, marginTop: space.lg }}>
          {loading
            ? [0, 1, 2].map((i) => <SkeletonBlock key={i} height={76} radius={radius.md} style={{ flex: 1 }} />)
            : stats.map((s) => (
                <Pressable
                  key={s.label}
                  onPress={s.onPress}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.value} ${s.label}. Open`}
                  style={({ pressed }) => [{ flex: 1, backgroundColor: color('bg/surface'), borderRadius: radius.md, padding: space.sm, opacity: pressed ? 0.94 : 1 }, shadow()]}
                >
                  <Text style={[type['type/numeral-display'], { color: s.warn ? color('semantic/warning') : color('text/primary'), fontSize: 26 }]}>{s.value}</Text>
                  <Text style={[type['type/caption'], { color: color('text/secondary'), marginTop: 2 }]} numberOfLines={1}>{s.label}</Text>
                </Pressable>
              ))}
        </View>

        {GROUPS.map((g) => (
          <View key={g.title} style={{ marginTop: space.xl, gap: space.xs }}>
            <Text style={[type['type/overline'], { color: color('text/tertiary') }]}>{g.title}</Text>
            {g.tools.map((t) => (
              <Pressable
                key={t.label}
                onPress={() => router.push(t.href)}
                accessibilityRole="button"
                style={({ pressed }) => [{ backgroundColor: color('bg/surface'), borderRadius: radius.md, padding: space.sm, flexDirection: 'row', alignItems: 'center', opacity: pressed ? 0.94 : 1 }, shadow()]}
              >
                <View style={{ width: 40, height: 40, borderRadius: radius.sm, backgroundColor: color('accent/tint'), alignItems: 'center', justifyContent: 'center' }}>
                  <t.Icon size={22} color={color('accent/default')} weight="duotone" />
                </View>
                <View style={{ flex: 1, marginLeft: space.sm }}>
                  <Text style={[type['type/h3'], { color: color('text/primary') }]}>{t.label}</Text>
                  <Text style={[type['type/caption'], { color: t.key === 'feedback' && feedbackCount > 0 ? color('semantic/warning') : color('text/tertiary'), marginTop: 2 }]} numberOfLines={1}>
                    {t.key === 'feedback' && feedbackCount > 0 ? `${feedbackCount}${newFeedback.data?.next_cursor ? '+' : ''} new` : t.text}
                  </Text>
                </View>
                <CaretRight size={18} color={color('text/tertiary')} />
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}
