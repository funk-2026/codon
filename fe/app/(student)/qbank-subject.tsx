import { useState } from 'react';
import { ScrollView } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle, Lock, PauseCircle } from 'phosphor-react-native';
import { ChapterTileGrid, EmptyState, ErrorBanner, FilterPills, ProgressStrip, Screen, ScreenHeader, SkeletonBlock, TextButton } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useAuth } from '@/src/auth/AuthContext';
import { getQBankOverview } from '@/src/api/qbank';
import { moduleMatches, moduleTitle, progressFraction, progressLine, QBANK_FILTERS, solvedLine, type QBankFilter } from '@/src/qbank/logic';
import { ROUTES } from '@/src/navigation/routes';

/** One subject: how many modules are done, the five-state filter, then the chapters as numbered tiles, two per row. */
export default function QBankSubjectRoute() {
  const { color, space, radius } = useTheme();
  const router = useRouter();
  const { user } = useAuth();
  const { subjectId } = useLocalSearchParams<{ subjectId?: string }>();
  const q = useQuery({ queryKey: ['qbank-overview', user?.selected_course_id], queryFn: () => getQBankOverview(user?.selected_course_id ?? undefined) });
  const [filter, setFilter] = useState<QBankFilter>('all');
  const subject = q.data?.find((s) => s.subject_id === subjectId);
  const mods = (subject?.modules ?? []).map((m, i) => ({ m, n: i + 1 })).filter(({ m }) => moduleMatches(m, filter));

  return (
    <Screen>
      <ScreenHeader title={subject?.name ?? 'QBank'} />
      {subject ? <ProgressStrip line={progressLine(subject)} fraction={progressFraction(subject)} /> : null}
      <FilterPills options={QBANK_FILTERS} value={filter} onChange={setFilter} />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.sm, paddingBottom: space['3xl'] }}>
        {q.isPending ? (
          [0, 1].map((i) => <SkeletonBlock key={i} height={160} radius={radius.lg} />)
        ) : q.isError ? (
          <ErrorBanner onRetry={() => void q.refetch()} />
        ) : mods.length === 0 ? (
          <EmptyState icon={<CheckCircle size={32} color={color('text/tertiary')} />} title={filter === 'all' ? 'No chapters yet' : 'Nothing here'} description={filter === 'all' ? 'Chapters appear as they are published.' : 'No chapters match this filter.'} action={filter !== 'all' ? <TextButton label="Show all" onPress={() => setFilter('all')} /> : undefined} />
        ) : (
          <ChapterTileGrid
            items={mods.map(({ m, n }) => ({
              key: m.test_id,
              n,
              title: moduleTitle(m),
              lines: [`${m.mcq_count} MCQs`, solvedLine(m) ?? ''],
              done: m.state === 'completed',
              badge: m.locked ? <Lock size={20} color={color('text/tertiary')} weight="fill" /> : m.state === 'completed' ? <CheckCircle size={22} color={color('semantic/success')} weight="fill" /> : m.state === 'paused' ? <PauseCircle size={22} color={color('semantic/warning')} weight="fill" /> : undefined,
              label: `${n}. ${moduleTitle(m)}. ${m.mcq_count} MCQs. ${solvedLine(m)}`,
              onPress: () => router.push({ pathname: ROUTES.student.qbankChapter, params: { testId: m.test_id } }),
            }))}
          />
        )}
      </ScrollView>
    </Screen>
  );
}
