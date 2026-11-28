import { Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CaretRight, FileText } from 'phosphor-react-native';
import { EmptyState, ErrorBanner, Screen, ScreenHeader, SkeletonBlock } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { useAuth } from '@/src/auth/AuthContext';
import { ROUTES } from '@/src/navigation/routes';
import { shadow } from '@/src/theme/elevation';
import { listBoards } from '@/src/api/structure';
import { useState } from 'react';

/** Board Papers (CR-004 section 12): boards of my course (CBSE, ICSE, Maharashtra Board…); a board opens its subjects. */
export default function BoardPapersRoute() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const course = auth.status === 'authenticated' ? auth.user.selected_course_id ?? undefined : undefined;
  const q = useQuery({ queryKey: ['board-papers', course], queryFn: () => listBoards(course), enabled: !!course });
  const [openBoard, setOpenBoard] = useState<string | null>(null);
  const boards = q.data ?? [];
  const board = boards.find((b) => b.id === openBoard);

  const row = (key: string, title: string, sub: string, onPress: () => void) => (
    <Pressable key={key} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`}
      style={({ pressed }) => [{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: color('bg/surface'), borderRadius: radius.lg, paddingHorizontal: space.md, opacity: pressed ? 0.94 : 1 }, shadow()]}>
      <View style={{ flex: 1 }}>
        <Text style={[type['type/h3'], { color: color('text/primary') }]}>{title}</Text>
        <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{sub}</Text>
      </View>
      <CaretRight size={18} color={color('text/tertiary')} />
    </Pressable>
  );

  return (
    <Screen>
      <ScreenHeader title={board ? board.name : 'Board Papers'} onBack={board ? () => setOpenBoard(null) : undefined} />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.sm, paddingBottom: space['3xl'] }}>
        {q.isPending ? (
          [0, 1, 2].map((i) => <SkeletonBlock key={i} height={60} radius={radius.lg} />)
        ) : q.isError ? (
          <ErrorBanner onRetry={() => void q.refetch()} />
        ) : boards.length === 0 ? (
          <EmptyState icon={<FileText size={32} color={color('text/tertiary')} />} title="No board papers yet" description="They appear here as soon as they are added." />
        ) : board ? (
          board.subjects.map((s) => row(s.id, s.name, `${s.papers} paper${s.papers === 1 ? '' : 's'}`, () => router.push({ pathname: ROUTES.student.boardPaperList, params: { subjectId: s.id, title: `${board.name} · ${s.name}` } })))
        ) : (
          boards.map((b) => row(b.id, b.name, `${b.subjects.length} subject${b.subjects.length === 1 ? '' : 's'}`, () => setOpenBoard(b.id)))
        )}
      </ScrollView>
    </Screen>
  );
}
