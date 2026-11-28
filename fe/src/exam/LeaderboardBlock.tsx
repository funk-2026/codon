import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { CaretRight, Lock, Trophy } from 'phosphor-react-native';
import { SkeletonBlock } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { getLeaderboard } from '@/src/api/exams';
import type { AttemptResultResponse } from '@/src/api/attempts';
import { ROUTES } from '@/src/navigation/routes';
import { shadow } from '@/src/theme/elevation';

const n = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));

/**
 * The Leaderboard block right under the score (CR additions G8): your rank, the top five, and Expand more for the
 * whole list. School-style tests have no public board, so only your rank shows. Hidden when there is nothing to show.
 */
export function LeaderboardBlock({ testId, cohort }: { testId: string; cohort?: AttemptResultResponse['cohort'] | null }) {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const q = useQuery({ queryKey: ['leaderboard', testId], queryFn: () => getLeaderboard(testId), retry: false, staleTime: 60_000 });
  const d = q.data;
  const card = (children: React.ReactNode) => (
    <View style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.md, padding: space.md, marginTop: space.lg, gap: space.sm }, shadow()]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <Trophy size={20} color={color('accent/default')} weight="fill" />
        <Text style={[type['type/h3'], { color: color('accent/default') }]}>Leaderboard</Text>
      </View>
      {children}
    </View>
  );

  if (q.isPending) return <SkeletonBlock height={140} radius={radius.md} style={{ marginTop: space.lg }} />;
  if (!d) return null; // results not out or offline: the score block above still stands
  if (d.locked || cohort?.locked) {
    return card(
      <Pressable onPress={() => router.push(ROUTES.student.subscriptionPlans)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Lock size={18} color={color('text/tertiary')} weight="fill" />
        <Text style={[type['type/body-m'], { color: color('text/secondary'), flex: 1 }]}>Ranks are for subscribers. {d.total} students took this test.</Text>
        <CaretRight size={16} color={color('text/tertiary')} />
      </Pressable>,
    );
  }
  const top = d.entries.slice(0, 5);
  const sub = [
    cohort?.top_percent != null ? `Top ${cohort.top_percent}%` : null,
    cohort?.percentile != null ? `percentile ${Math.round(cohort.percentile)}` : null,
    d.me ? `score ${n(d.me.score)}` : null,
  ].filter(Boolean).join(' · ');
  return card(
    <>
      {d.me ? (
        <View style={{ backgroundColor: color('accent/tint'), borderRadius: radius.sm, padding: space.sm }}>
          <Text style={[type['type/h2'], { color: color('text/primary') }]}>{d.me.estimated ? 'Your estimated rank' : 'Your rank'}: {d.me.rank} of {d.me.total}</Text>
          {sub ? <Text style={[type['type/caption'], { color: color('text/secondary'), marginTop: 2 }]}>{sub}</Text> : null}
          {d.me.estimated ? <Text style={[type['type/caption'], { color: color('text/tertiary'), marginTop: 2 }]}>Estimated against the students who took it in the live window.</Text> : null}
        </View>
      ) : null}
      {d.public && top.length > 0 ? (
        <View>
          {top.map((e, i) => (
            <View key={`${e.rank}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 40, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: color('border/subtle') }}>
              <Text style={[type['type/body-m-medium'], { color: color('text/secondary'), width: 36 }]}>#{e.rank}</Text>
              <Text style={[type['type/body-m'], { color: color('text/primary'), flex: 1, fontWeight: e.is_me ? '700' : '400' }]} numberOfLines={1}>{e.name}{e.is_me ? ' (you)' : ''}</Text>
              <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]}>{n(e.score)}</Text>
            </View>
          ))}
        </View>
      ) : !d.public ? (
        <Text style={[type['type/caption'], { color: color('text/secondary') }]}>This test has no public leaderboard. Only you can see your position.</Text>
      ) : null}
      {d.public && d.total > top.length ? (
        <Pressable
          onPress={() => router.push({ pathname: ROUTES.student.testLeaderboard, params: { id: testId, all: '1' } })}
          accessibilityRole="button"
          style={({ pressed }) => ({ minHeight: 44, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: color('accent/default'), opacity: pressed ? 0.8 : 1 })}
        >
          <Text style={[type['type/body-m-medium'], { color: color('accent/default') }]}>Expand more</Text>
        </Pressable>
      ) : null}
    </>,
  );
}
