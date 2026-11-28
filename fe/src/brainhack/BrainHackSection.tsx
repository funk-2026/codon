import { useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Lightbulb, PlayCircle } from 'phosphor-react-native';
import { EmptyState, FilterPills, SecondaryButton, SkeletonBlock, TextButton } from '@/src/components';
import { LectureRow } from '@/src/video/LectureRow';
import { useTheme } from '@/src/theme/ThemeProvider';
import { getBrainHackCategories, listBrainHacks, type BrainHack } from '@/src/api/discover';
import { MediaImage, type MediaMap } from '@/src/rich';
import { ROUTES } from '@/src/navigation/routes';

export const BRAIN_HACK_CATEGORIES = ['Speed Reading', 'Fourth Book', 'Sleep', 'Breathing'] as const;

const mmss = (s?: number) => (s && s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');

/** One section of the Brain Hack tab: a title, All plus the four categories, and its cards. Each section filters on its own. */
export function BrainHackSection({ kind, title }: { kind: 'article' | 'video'; title: string }) {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const [category, setCategory] = useState<string | undefined>();
  const cats = useQuery({ queryKey: ['brain-hack-categories'], queryFn: getBrainHackCategories, staleTime: 10 * 60_000, select: (r) => (r.categories as (string | { key: string; label: string })[]).map((c) => (typeof c === 'string' ? c : c.label ?? c.key)) });
  const categories = cats.data?.length ? cats.data : [...BRAIN_HACK_CATEGORIES];
  const q = useInfiniteQuery({
    // Videos come as one numbered list (Video 1, 2, 3…), filtered here so the numbers never change with the filter.
    queryKey: ['brain-hacks', kind, kind === 'video' ? 'all' : category],
    queryFn: ({ pageParam }) => listBrainHacks({ kind, category: kind === 'video' ? undefined : category, limit: kind === 'video' ? 500 : 10, cursor: pageParam ?? undefined }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const allRows: BrainHack[] = q.data?.pages.flatMap((p) => p.brain_hacks) ?? [];
  const numberOf = new Map(allRows.map((h, i) => [h.id, i + 1]));
  const rows = kind === 'video' && category ? allRows.filter((h) => h.category === category) : allRows;
  const media: MediaMap = Object.assign({}, ...(q.data?.pages.map((p) => p.media ?? {}) ?? []));

  const options = [{ key: 'all', label: 'All' }, ...categories.map((c) => ({ key: c, label: c }))];

  return (
    <View style={{ gap: space.sm }}>
      <Text style={[type['type/h2'], { color: color('text/primary') }]}>{title}</Text>
      {/* All the tags show at once, wrapping to a second line, so none hides off the edge of the screen. */}
      <FilterPills wrap inset={false} marginTop={0} options={options} value={category ?? 'all'} onChange={(k) => setCategory(k === 'all' ? undefined : k)} />

      {q.isPending ? (
        <SkeletonBlock height={72} radius={radius.md} />
      ) : q.isError ? (
        <EmptyState icon={<Lightbulb size={28} color={color('semantic/danger')} />} title={`Couldn’t load ${title.toLowerCase()}`} description="Check your connection and try again." action={<TextButton label="Retry" onPress={() => void q.refetch()} />} />
      ) : rows.length === 0 ? (
        <Text style={[type['type/body-m'], { color: color('text/tertiary'), paddingVertical: space.sm }]}>
          {category ? `No ${title.toLowerCase()} in ${category} yet.` : `New ${title.toLowerCase()} are on the way.`}
        </Text>
      ) : (
        <>
          {rows.map((h) => {
            const cover = h.cover_media_id ? media[h.cover_media_id] : undefined;
            const video = kind === 'video';
            return (
              <LectureRow
                key={h.id}
                title={video ? `Video ${numberOf.get(h.id)}` : h.title}
                detail={video ? [h.title, mmss(h.duration_seconds)].filter(Boolean).join(' · ') : `${h.category} · ${h.read_minutes} min read`}
                cover={
                  cover ? (
                    <>
                      <MediaImage media={cover} variant="thumb" maxHeight={56} />
                      {video ? <View style={{ position: 'absolute' }}><PlayCircle size={28} color="#fff" weight="fill" /></View> : null}
                    </>
                  ) : video ? (
                    <PlayCircle size={30} color={color('accent/default')} weight="duotone" />
                  ) : (
                    <Lightbulb size={26} color={color('accent/default')} weight="duotone" />
                  )
                }
                label={`${h.title}. ${h.category}. ${video ? mmss(h.duration_seconds) || 'video' : `${h.read_minutes} minute read`}`}
                onPress={() => router.push({ pathname: video ? ROUTES.student.brainHackVideo : ROUTES.student.brainHackDetail, params: { id: h.id } })}
              />
            );
          })}
          {q.hasNextPage ? <SecondaryButton label={q.isFetchingNextPage ? 'Loading…' : 'Show more'} onPress={() => void q.fetchNextPage()} loading={q.isFetchingNextPage} /> : null}
        </>
      )}
    </View>
  );
}
