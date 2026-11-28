import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { VideoView } from 'expo-video';
import { CaretRight, Lightbulb, PlayCircle } from 'phosphor-react-native';
import { EmptyState, Screen, ScreenHeader, SkeletonBlock, TextButton } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { getBrainHack, listBrainHacks } from '@/src/api/discover';
import { useVideoSession } from '@/src/video/VideoSession';
import { PLAYBACK_SPEEDS, speedLabel } from '@/src/video/lectureState';
import { ROUTES } from '@/src/navigation/routes';

/**
 * A Brain Hack video in the lecture player (CR-004 section 24): the same shared player, speeds and fullscreen as video
 * lectures, titled Video N by its place in the list, with the next video below.
 */
export default function BrainHackVideoRoute() {
  const { color, type, space, radius } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const q = useQuery({ queryKey: ['brain-hack', id], queryFn: () => getBrainHack(String(id)), enabled: !!id });
  const all = useQuery({ queryKey: ['brain-hacks', 'video', 'all'], queryFn: () => listBrainHacks({ kind: 'video', limit: 500 }), staleTime: 60_000 });
  const h = q.data?.brain_hack;
  const url = h?.playback_url || h?.video_url || '';
  const list = all.data?.brain_hacks ?? [];
  const idx = list.findIndex((x) => x.id === id);
  const next = idx >= 0 ? list[idx + 1] : undefined;
  const { player, start, close } = useVideoSession();
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    if (!url || !id) return;
    start({ id: `brain-hack:${id}`, title: h?.title ?? 'Video', url });
    player.play();
    return () => close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, id]);

  const label = idx >= 0 ? `Video ${idx + 1}` : 'Video';
  return (
    <Screen>
      <ScreenHeader title={label} />
      {q.isPending ? (
        <View style={{ padding: space.md }}><SkeletonBlock height={220} /></View>
      ) : q.isError || !url ? (
        <EmptyState icon={<Lightbulb size={32} color={color('text/tertiary')} />} title="This video isn’t available" description="It may still be processing or was removed. Try again in a moment." action={<TextButton label="Try again" onPress={() => void q.refetch()} />} />
      ) : (
        <ScrollView>
          <VideoView player={player} style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' }} contentFit="contain" nativeControls allowsPictureInPicture fullscreenOptions={{ enable: true }} />
          <View style={{ padding: space.md, gap: space.sm }}>
            <Text style={[type['type/h2'], { color: color('text/primary') }]}>{h?.title}</Text>
            <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{h?.category}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {PLAYBACK_SPEEDS.map((s) => (
                <Pressable key={s} onPress={() => { setSpeed(s); player.playbackRate = s; }} accessibilityRole="button" accessibilityState={{ selected: speed === s }}
                  style={{ minHeight: 36, paddingHorizontal: space.sm, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: speed === s ? color('accent/default') : color('border/subtle'), backgroundColor: speed === s ? color('accent/tint') : color('bg/surface') }}>
                  <Text style={[type['type/caption'], { color: speed === s ? color('accent/default') : color('text/primary') }]}>{speedLabel(s)}</Text>
                </Pressable>
              ))}
            </View>
            {next ? (
              <Pressable onPress={() => router.replace({ pathname: ROUTES.student.brainHackVideo, params: { id: next.id } })} accessibilityRole="button"
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 56, backgroundColor: color('bg/surface'), borderRadius: radius.md, paddingHorizontal: space.md }}>
                <PlayCircle size={26} color={color('accent/default')} weight="duotone" />
                <Text style={[type['type/body-m-medium'], { color: color('text/primary'), flex: 1 }]} numberOfLines={1}>Next: Video {idx + 2} · {next.title}</Text>
                <CaretRight size={18} color={color('text/tertiary')} />
              </Pressable>
            ) : null}
          </View>
        </ScrollView>
      )}
    </Screen>
  );
}
