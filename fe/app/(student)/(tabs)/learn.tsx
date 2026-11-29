import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Animated from 'react-native-reanimated';
import { useQueries, useQuery } from '@tanstack/react-query';
import { MonitorPlay } from 'phosphor-react-native';
import { tabContentWidth, CollapsingHeader, EmptyState, ErrorBanner, ProgressLink, SecondaryButton, SkeletonBlock, SortBar, StructureCardGrid, TextButton, sortCards, useCollapsingHeader, useSortPref } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useAuth } from '@/src/auth/AuthContext';
import { getCurriculum, switchedOn } from '@/src/api/courses';
import { ROUTES } from '@/src/navigation/routes';
import { listSubjectVideos } from '@/src/api/content';
import { lectureState } from '@/src/video/lectureState';
import { TabHeaderActions } from '@/src/components/TabHeaderActions';
import { usePullRefresh, RefreshPill } from '@/src/components/PullRefresh';

/** Video (CR6): Downloaded and Sample Videos, then the subjects as cards with Sort by; "modules" replaces "lectures". */
export default function VideoTabRoute() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const { user } = useAuth();
  const header = useCollapsingHeader(64);
  const pull = usePullRefresh(header.maxHeight);
  const cur = useQuery({ queryKey: ['curriculum', user?.selected_course_id], queryFn: () => getCurriculum(String(user?.selected_course_id)), enabled: !!user?.selected_course_id, staleTime: 10 * 60_000 });
  // Course Structure order (CR-004 section 21)
  // Subjects whose Videos are switched off in Course Structure are left out.
  const subjects = (cur.data?.course.subjects ?? []).filter((s) => switchedOn('videos', s));
  // Lectures watched per subject: the same lists the subject page uses, so opening a subject is instant.
  const [sort, setSort] = useSortPref('video');
  const lectures = useQueries({ queries: subjects.map((s) => ({ queryKey: ['subject-videos', s.id], queryFn: () => listSubjectVideos(s.id), staleTime: 60_000 })) });

  return (
    <View style={{ flex: 1, backgroundColor: color('bg/canvas') }}>
      <CollapsingHeader
        state={header}
        expanded={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={[type['type/h1'], { color: color('header/text') }]}>Video</Text>
              <Text style={[type['type/body-m'], { color: color('header/text-secondary'), marginTop: space['2xs'] }]}>Watch chapter by chapter</Text>
            </View>
            <TabHeaderActions size="large" />
          </View>
        }
        compact={<View style={{ flexDirection: 'row', alignItems: 'center' }}><Text style={[type['type/h3'], { color: color('header/text'), flex: 1 }]}>Video</Text><TabHeaderActions size="small" /></View>}
      />
      <Animated.ScrollView
        style={{ flex: 1 }}
        onScroll={header.onScroll}
        refreshControl={pull.control}
        scrollEventThrottle={16}
        scrollIndicatorInsets={{ top: header.minHeight }}
        contentContainerStyle={{ ...tabContentWidth, paddingHorizontal: space.md, paddingTop: header.maxHeight + space.md, paddingBottom: space['3xl'], gap: space.sm }}
        showsVerticalScrollIndicator={false}
      >
        {/* CR6: Downloaded and Sample Videos, then SUBJECTS with Sort by, then the subject cards. */}
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}><SecondaryButton label="Downloaded" onPress={() => router.push(ROUTES.student.downloads)} /></View>
          <View style={{ flex: 1 }}><SecondaryButton label="Sample Videos" onPress={() => router.push(ROUTES.student.freeVideos)} /></View>
        </View>
        <SortBar value={sort} onChange={setSort} />

        {cur.isPending ? (
          <SkeletonBlock height={180} radius={radius.lg} />
        ) : cur.isError ? (
          <ErrorBanner onRetry={() => void cur.refetch()} />
        ) : subjects.length === 0 ? (
          <EmptyState icon={<MonitorPlay size={32} color={color('text/tertiary')} />} title="No subjects yet" description="Video classes will appear here as they are published." action={<TextButton label="Refresh" onPress={() => void cur.refetch()} />} />
        ) : (
          <StructureCardGrid
            items={sortCards(
              subjects.map((s, i) => {
                const vids = lectures[i]?.data?.videos;
                const done = vids ? vids.filter((v) => lectureState(v) === 'completed').length : 0;
                const total = vids?.length ?? 0;
                return {
                  key: s.id,
                  name: s.name,
                  icon: s.icon_media_id ? cur.data?.media?.[s.icon_media_id] ?? null : null,
                  done,
                  total,
                  unit: 'modules',
                  pending: !vids,
                  label: vids ? `${s.name}. ${done} of ${total} modules completed` : `${s.name}. Open modules`,
                  onPress: () => router.push({ pathname: ROUTES.student.videoSubject, params: { subjectId: s.id, name: s.name } }),
                };
              }),
              sort,
            )}
          />
        )}
        <ProgressLink title="My video progress" onPress={() => router.push({ pathname: ROUTES.student.analytics, params: { area: 'video' } })} />

      </Animated.ScrollView>
      <RefreshPill visible={pull.refreshing} top={header.maxHeight} />
    </View>
  );
}
