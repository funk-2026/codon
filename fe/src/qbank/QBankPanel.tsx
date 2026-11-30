import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Folder } from 'phosphor-react-native';
import { EmptyState, ErrorBanner, ProgressLink, SkeletonBlock, SortBar, StructureCardGrid, TextButton, sortCards, useSortPref } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useAuth } from '@/src/auth/AuthContext';
import { getQBankOverview } from '@/src/api/qbank';
import { useRefetchOnFocus } from '@/src/queries/useRefetchOnFocus';
import { ROUTES } from '@/src/navigation/routes';

/**
 * The QBank tab body (CR6): SUBJECTS with Sort by, then the subject cards (round icon, name, "attempted / total
 * questions", progress bar). Bookmarks and progress sit under the grid.
 */
export function QBankPanel() {
  const { color, space, radius } = useTheme();
  const router = useRouter();
  const { user } = useAuth();
  const q = useQuery({ queryKey: ['qbank-overview', user?.selected_course_id], queryFn: () => getQBankOverview(user?.selected_course_id ?? undefined) });
  useRefetchOnFocus(() => void q.refetch());
  const [sort, setSort] = useSortPref('qbank');

  return (
    <View style={{ gap: space.sm }}>
      <SortBar value={sort} onChange={setSort} />
      {q.isPending ? (
        <SkeletonBlock height={180} radius={radius.lg} />
      ) : q.isError ? (
        <ErrorBanner onRetry={() => void q.refetch()} />
      ) : q.data.length === 0 ? (
        <EmptyState icon={<Folder size={32} color={color('text/tertiary')} />} title="No QBank yet" description="Chapters appear here as they are published." action={<TextButton label="Refresh" onPress={() => void q.refetch()} />} />
      ) : (
        <StructureCardGrid
          items={sortCards(
            q.data.map((s) => {
              const done = s.questions_attempted ?? 0;
              const total = s.questions_total ?? 0;
              return {
                key: s.subject_id,
                name: s.name,
                icon: s.icon,
                done,
                total,
                unit: 'questions',
                label: `${s.name}. ${done} of ${total} questions attempted`,
                onPress: () => router.push({ pathname: ROUTES.student.qbankSubject, params: { subjectId: s.subject_id } }),
              };
            }),
            sort,
          )}
        />
      )}
      <View style={{ marginTop: space.sm, gap: space.sm }}>
        <ProgressLink title="Bookmarks" onPress={() => router.push(ROUTES.student.bookmarks)} />
        <ProgressLink title="My QBank progress" onPress={() => router.push({ pathname: ROUTES.student.analytics, params: { area: 'qbank' } })} />
      </View>
    </View>
  );
}
