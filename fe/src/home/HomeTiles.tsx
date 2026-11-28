import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { BookmarkSimple, Cards, FileText, Pulse, TreeStructure, UsersThree } from 'phosphor-react-native';
import type { Icon } from 'phosphor-react-native';
import { useTheme } from '@/src/theme/ThemeProvider';
import { ROUTES } from '@/src/navigation/routes';
import { shadow } from '@/src/theme/elevation';
import { useAuth } from '@/src/auth/AuthContext';
import { listBoards } from '@/src/api/structure';
import { listFaculty } from '@/src/api/reference';

type Tile = { label: string; text: string; Icon: Icon; href: string };

const BASE: Tile[] = [
  { label: 'Bookmarks', text: 'Saved questions', Icon: BookmarkSimple, href: ROUTES.student.bookmarks },
  { label: 'Schema', text: 'Topics and how often asked', Icon: TreeStructure, href: ROUTES.student.schema },
  { label: 'Flashcards', text: 'Quick recall', Icon: Cards, href: ROUTES.student.flashcards },
  { label: 'Pulse', text: 'One-minute revision', Icon: Pulse, href: ROUTES.student.pulse },
];

/**
 * Equal tiles, two per row: Bookmarks and Schema, Flashcards and Pulse, then Board Papers and Faculty (CR-004 section 12).
 * Board Papers shows when the student's course has papers; Faculty when the admin has added people.
 */
export function HomeTiles() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const course = auth.status === 'authenticated' ? auth.user.selected_course_id ?? undefined : undefined;
  const boards = useQuery({ queryKey: ['board-papers', course], queryFn: () => listBoards(course), enabled: !!course, staleTime: 5 * 60_000 });
  const faculty = useQuery({ queryKey: ['faculty'], queryFn: listFaculty, staleTime: 5 * 60_000 });
  const tiles = [...BASE];
  if ((boards.data ?? []).length > 0) tiles.push({ label: 'Board Papers', text: 'Papers by board and subject', Icon: FileText, href: ROUTES.student.boardPapers });
  if ((faculty.data?.faculty ?? []).length > 0) tiles.push({ label: 'Faculty', text: 'Our team and faculty', Icon: UsersThree, href: ROUTES.student.team });
  const rows: Tile[][] = [];
  for (let i = 0; i < tiles.length; i += 2) rows.push(tiles.slice(i, i + 2));
  return (
    <View style={{ gap: space.sm }}>
      {rows.map((row, ri) => (
        <View key={ri} style={{ flexDirection: 'row', gap: space.sm }}>
          {row.map((t) => (
            <Pressable
              key={t.label}
              onPress={() => router.push(t.href as never)}
              accessibilityRole="button"
              accessibilityLabel={`${t.label}. ${t.text}`}
              style={({ pressed }) => [{ flex: 1, minHeight: 92, backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.md, justifyContent: 'space-between', opacity: pressed ? 0.94 : 1 }, shadow()]}
            >
              <t.Icon size={28} color={color('accent/default')} weight="duotone" />
              <View>
                <Text style={[type['type/h3'], { color: color('text/primary') }]}>{t.label}</Text>
                <Text style={[type['type/caption'], { color: color('text/tertiary') }]} numberOfLines={1}>{t.text}</Text>
              </View>
            </Pressable>
          ))}
          {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
        </View>
      ))}
    </View>
  );
}
