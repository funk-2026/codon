import { Pressable, ScrollView, Text } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { FilePdf } from 'phosphor-react-native';
import { EmptyState, ErrorBanner, Screen, ScreenHeader, SkeletonBlock } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { ROUTES } from '@/src/navigation/routes';
import { shadow } from '@/src/theme/elevation';
import { listBoardPapers } from '@/src/api/structure';

/** One board subject's papers (Paper 1, Paper 2, …) in the admin's order. A paper opens in the PDF viewer. */
export default function BoardPaperListRoute() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const { subjectId, title } = useLocalSearchParams<{ subjectId?: string; title?: string }>();
  const q = useQuery({ queryKey: ['board-papers', 'subject', subjectId], queryFn: () => listBoardPapers(String(subjectId)), enabled: !!subjectId });
  const papers = q.data?.papers ?? [];
  return (
    <Screen>
      <ScreenHeader title={title ?? (q.data ? `${q.data.board.name} · ${q.data.subject.name}` : 'Papers')} />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.sm, paddingBottom: space['3xl'] }}>
        {q.isPending ? (
          [0, 1, 2].map((i) => <SkeletonBlock key={i} height={56} radius={radius.lg} />)
        ) : q.isError ? (
          <ErrorBanner onRetry={() => void q.refetch()} />
        ) : papers.length === 0 ? (
          <EmptyState icon={<FilePdf size={32} color={color('text/tertiary')} />} title="No papers yet" description="They appear here as soon as they are added." />
        ) : (
          papers.map((p) => (
            <Pressable key={p.id} onPress={() => router.push({ pathname: ROUTES.student.referenceDoc, params: { id: p.id } })} accessibilityRole="button" accessibilityLabel={`${p.title}. Open PDF`}
              style={({ pressed }) => [{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: color('bg/surface'), borderRadius: radius.lg, paddingHorizontal: space.md, opacity: pressed ? 0.94 : 1 }, shadow()]}>
              <FilePdf size={22} color={color('accent/default')} weight="duotone" />
              <Text style={[type['type/body-l'], { color: color('text/primary'), flex: 1 }]} numberOfLines={2}>{p.title}</Text>
              <Text style={[type['type/caption'], { color: color('accent/default') }]}>Open</Text>
            </Pressable>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}
