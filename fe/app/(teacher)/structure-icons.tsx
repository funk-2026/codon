import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { CaretDown, CaretRight } from 'phosphor-react-native';
import { EmptyState, ErrorBanner, Screen, ScreenHeader, SkeletonBlock, TextButton } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { shadow } from '@/src/theme/elevation';
import { useCurriculum } from '@/src/queries/curriculum';
import { CourseLine } from '@/src/course/CourseLine';
import { IconSheet, type IconTarget } from '@/src/structure/IconSheet';
import { RoundIcon } from '@/src/structure/RoundIcon';

/**
 * Subject and chapter icons (CR6, teacher and admin): every subject and chapter of the working course with its round
 * icon. One icon is used on both the Video and QBank tabs.
 */
export default function StructureIconsRoute() {
  const { color, type, space, radius } = useTheme();
  const q = useCurriculum();
  const [open, setOpen] = useState<string | null>(null);
  const [target, setTarget] = useState<IconTarget | null>(null);
  const subjects = q.data?.course.subjects ?? [];
  const icon = (id?: string | null) => (id ? q.data?.media?.[id] ?? null : null);
  const row = (kind: 'subject' | 'chapter', id: string, name: string, iconId?: string | null, indent = 0) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 60, paddingLeft: indent }}>
      <RoundIcon media={icon(iconId)} name={name} size={kind === 'subject' ? 44 : 36} />
      <Text style={[kind === 'subject' ? type['type/h3'] : type['type/body-m-medium'], { color: color('text/primary'), flex: 1 }]} numberOfLines={2}>{name}</Text>
      <TextButton label={iconId ? 'Change' : 'Upload icon'} onPress={() => setTarget({ kind, id, name, icon: icon(iconId) })} />
    </View>
  );
  return (
    <Screen>
      <ScreenHeader title="Subject and chapter icons" />
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.sm, paddingBottom: space['3xl'] }}>
        <CourseLine />
        <Text style={[type['type/caption'], { color: color('text/secondary') }]}>Each icon shows in a circle on the Video and QBank tabs. Without one, students see the first letter of the name.</Text>
        {q.isPending ? (
          [0, 1, 2].map((i) => <SkeletonBlock key={i} height={64} radius={radius.md} />)
        ) : q.isError ? (
          <ErrorBanner onRetry={() => void q.refetch()} />
        ) : subjects.length === 0 ? (
          <EmptyState title="No subjects yet" description="Subjects are added in Course Structure." />
        ) : (
          subjects.map((s) => {
            const expanded = open === s.id;
            return (
              <View key={s.id} style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.md, paddingHorizontal: space.sm }, shadow()]}>
                {row('subject', s.id, s.name, s.icon_media_id)}
                <Pressable onPress={() => setOpen(expanded ? null : s.id)} accessibilityRole="button" accessibilityState={{ expanded }} style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, borderTopWidth: 1, borderTopColor: color('border/subtle') }}>
                  {expanded ? <CaretDown size={14} color={color('text/tertiary')} /> : <CaretRight size={14} color={color('text/tertiary')} />}
                  <Text style={[type['type/caption'], { color: color('text/secondary') }]}>{(s.chapters ?? []).length} chapters</Text>
                </Pressable>
                {expanded ? (s.chapters ?? []).map((c) => <View key={c.id} style={{ borderTopWidth: 1, borderTopColor: color('border/subtle') }}>{row('chapter', c.id, c.name, c.icon_media_id, space.md)}</View>) : null}
              </View>
            );
          })
        )}
      </ScrollView>
      <IconSheet target={target} onClose={() => setTarget(null)} />
    </Screen>
  );
}
