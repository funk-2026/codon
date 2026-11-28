import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { BookmarkSimple, ChartLineUp, Folder } from 'phosphor-react-native';
import { EmptyState, ErrorBanner, HalfTiles, SkeletonBlock, SubjectTileGrid, TextButton } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useAuth } from '@/src/auth/AuthContext';
import { getQBankOverview } from '@/src/api/qbank';
import { useRefetchOnFocus } from '@/src/queries/useRefetchOnFocus';
import { ROUTES } from '@/src/navigation/routes';

/** The QBank tab body (CR-004 section 10): Bookmarks and My QBank progress side by side, then the subjects as square tiles, two per row. */
export function QBankPanel() {
  const { color, space, radius } = useTheme();
  const router = useRouter();
  const { user } = useAuth();
  const q = useQuery({ queryKey: ['qbank-overview', user?.selected_course_id], queryFn: () => getQBankOverview(user?.selected_course_id ?? undefined) });
  useRefetchOnFocus(() => void q.refetch());

  return (
    <View style={{ gap: space.sm }}>
      <HalfTiles tiles={[
        { icon: <BookmarkSimple size={26} color={color('accent/default')} weight="duotone" />, title: 'Bookmarks', caption: 'Saved questions', onPress: () => router.push(ROUTES.student.bookmarks) },
        { icon: <ChartLineUp size={26} color={color('accent/default')} weight="duotone" />, title: 'My QBank progress', accent: true, onPress: () => router.push({ pathname: ROUTES.student.analytics, params: { area: 'qbank' } }) },
      ]} />

      {q.isPending ? (
        <SkeletonBlock height={160} radius={radius.lg} />
      ) : q.isError ? (
        <ErrorBanner onRetry={() => void q.refetch()} />
      ) : q.data.length === 0 ? (
        <EmptyState icon={<Folder size={32} color={color('text/tertiary')} />} title="No QBank yet" description="Chapters appear here as they are published." action={<TextButton label="Refresh" onPress={() => void q.refetch()} />} />
      ) : (
        <SubjectTileGrid items={q.data.map((s) => ({
          key: s.subject_id,
          name: s.name,
          progress: { done: s.completed, total: s.total, unit: 'modules' },
          label: `${s.name}. ${s.completed} of ${s.total} modules`,
          onPress: () => router.push({ pathname: ROUTES.student.qbankSubject, params: { subjectId: s.subject_id } }),
        }))} />
      )}
    </View>
  );
}
