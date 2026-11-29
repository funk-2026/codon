import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Linking, Pressable, Text, View, useWindowDimensions, type ListViewToken as ViewToken } from 'react-native';
import { Image } from 'expo-image';
import { BANNER_ASPECT, isYouTubeUrl, liveOnLabel } from './banner';
import { useRouter, type Href } from 'expo-router';
import { Flame, PlayCircle } from 'phosphor-react-native';
import { useTheme } from '@/src/theme/ThemeProvider';
import { getHomeUpdates, listBrainHacks, type BrainHack, type HomeUpdate } from '@/src/api/discover';
import { MediaImage, type MediaMap } from '@/src/rich';
import { ROUTES, normalizeRoute } from '@/src/navigation/routes';

/**
 * Only in-app routes may be opened from server-supplied CTAs. A content editor
 * can't send a student to an arbitrary URL or a screen for another role.
 */
const ALLOWED_PREFIXES = ['/(student)/'];
export function safeRoute(route?: string): string | null {
  if (!route) return null;
  const r = route.trim();
  if (!r.startsWith('/') || r.includes('://') || r.includes('..')) return null;
  return ALLOWED_PREFIXES.some((p) => r.startsWith(p)) ? normalizeRoute(r) : null;
}

/** Admin-curated updates. Renders NOTHING when there are none — no placeholder content (CM-E12). */
export function HomeUpdatesCarousel() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  // On a tablet the banner stays a readable size (16:9 at full width would fill the screen).
  const cardWidth = Math.min(width - space.md * 2, 720);
  const [updates, setUpdates] = useState<HomeUpdate[]>([]);
  const [media, setMedia] = useState<MediaMap>({});
  const [slide, setSlide] = useState(0);
  const listRef = useRef<FlatList<HomeUpdate>>(null);
  const paused = useRef(false);

  useEffect(() => {
    getHomeUpdates().then((r) => { setUpdates(r.updates ?? []); setMedia(r.media ?? {}); }).catch(() => setUpdates([]));
  }, []);

  useEffect(() => {
    if (updates.length < 2) return;
    const t = setInterval(() => {
      if (paused.current) return;
      listRef.current?.scrollToIndex({ index: (slide + 1) % updates.length, animated: true });
    }, 6000);
    return () => clearInterval(t);
  }, [slide, updates.length]);

  // FlatList wants one stable callback for its whole life, so it is created once.
  const [onViewable] = useState(() => (info: { viewableItems: ViewToken[] }) => {
    const first = info.viewableItems[0];
    if (first?.index != null) setSlide(first.index);
  });

  if (updates.length === 0) return null;

  return (
    <View style={{ marginTop: space.lg }} accessibilityRole="summary">
      <FlatList
        ref={listRef}
        data={updates}
        keyExtractor={(u) => u.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScrollToIndexFailed={() => {}}
        getItemLayout={(_, i) => ({ length: cardWidth, offset: cardWidth * i, index: i })}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        onScrollBeginDrag={() => (paused.current = true)}
        onScrollEndDrag={() => (paused.current = false)}
        style={{ width: cardWidth, alignSelf: 'center' }}
        renderItem={({ item }) => {
          const route = safeRoute(item.cta_route);
          const img = item.media_id ? media[item.media_id] : undefined;
          const yt = item.youtube_url && isYouTubeUrl(item.youtube_url) ? item.youtube_url : null;
          const live = item.live_at ? liveOnLabel(item.live_at) : '';
          // A banner with a YouTube link opens the video or live stream (the YouTube app when installed).
          return (
            <Pressable
              disabled={!yt}
              onPress={() => yt && void Linking.openURL(yt)}
              accessibilityRole={yt ? 'link' : undefined}
              accessibilityLabel={yt ? `${item.title}. ${live ? `${live}. ` : ''}Opens YouTube` : undefined}
              style={{ width: cardWidth - 12, marginRight: 12, backgroundColor: color('accent/tint'), borderRadius: radius.lg, padding: img ? 0 : space.md, minHeight: 140, gap: space.xs, overflow: 'hidden' }}
            >
              {img ? (
                <View>
                  <Image source={{ uri: img.url }} style={{ width: '100%', aspectRatio: BANNER_ASPECT }} contentFit="cover" accessibilityIgnoresInvertColors />
                  {live ? (
                    <View style={{ position: 'absolute', left: space.sm, bottom: space.sm, backgroundColor: color('semantic/danger'), borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 3 }}>
                      <Text style={[type['type/caption'], { color: '#fff', fontWeight: '600' }]}>{live}</Text>
                    </View>
                  ) : null}
                  {yt ? <View style={{ position: 'absolute', right: space.sm, top: space.sm }}><PlayCircle size={32} color="#fff" weight="fill" /></View> : null}
                </View>
              ) : live ? (
                <View style={{ alignSelf: 'flex-start', backgroundColor: color('semantic/danger'), borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 3 }}>
                  <Text style={[type['type/caption'], { color: '#fff', fontWeight: '600' }]}>{live}</Text>
                </View>
              ) : null}
              <View style={{ paddingHorizontal: img ? space.md : 0, paddingBottom: img ? space.sm : 0, gap: space.xs }}>
              <Text style={[type['type/h3'], { color: color('text/primary') }]} numberOfLines={2}>{item.title}</Text>
              {item.body ? <Text style={[type['type/body-m'], { color: color('text/secondary') }]} numberOfLines={2}>{item.body}</Text> : null}
              {route && item.cta_label ? (
                <Pressable onPress={() => router.push(route as Href)} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={[type['type/body-m-medium'], { color: color('accent/default') }]}>{item.cta_label} →</Text>
                </Pressable>
              ) : yt ? (
                <Text style={[type['type/body-m-medium'], { color: color('accent/default') }]}>Watch on YouTube →</Text>
              ) : null}
              </View>
            </Pressable>
          );
        }}
      />
      {updates.length > 1 ? (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.xs, marginTop: space.xs }}>
          {updates.map((u, i) => (
            <View key={u.id} style={{ width: i === slide ? 24 : 8, height: 8, borderRadius: 4, backgroundColor: i === slide ? color('accent/default') : color('border/strong') }} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** One Brain Hack for today (rotates daily) with a link to the full list; hidden when there are none or the request fails. */
export function BrainHackOfTheDay() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const [rows, setRows] = useState<BrainHack[]>([]);
  const [dayIndex] = useState(() => Math.floor(Date.now() / 86_400_000));

  const load = useCallback(() => {
    listBrainHacks({ limit: 12, kind: 'article' }).then((r) => setRows(r.brain_hacks)).catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);

  if (rows.length === 0) return null;
  const item = rows[dayIndex % rows.length];
  return (
    <View style={{ marginTop: space.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm }}>
        <Text style={[type['type/overline'], { color: color('text/tertiary') }]}>BRAIN HACK OF THE DAY</Text>
        <Pressable onPress={() => router.push(ROUTES.student.support)} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={[type['type/caption'], { color: color('accent/default') }]}>See all →</Text>
        </Pressable>
      </View>
      <Pressable
        onPress={() => router.push({ pathname: ROUTES.student.brainHackDetail, params: { id: item.id } })}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}. ${item.read_minutes} minute read`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.md, opacity: pressed ? 0.94 : 1 })}
      >
        <View style={{ width: 48, height: 48, backgroundColor: color('accent/tint'), borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' }}>
          <Flame size={26} color={color('highlight/default')} weight="duotone" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[type['type/h3'], { color: color('text/primary') }]} numberOfLines={2}>{item.title}</Text>
          <Text style={[type['type/caption'], { color: color('text/tertiary'), marginTop: 2 }]}>{item.category} · {item.read_minutes} min read</Text>
        </View>
      </Pressable>
    </View>
  );
}
