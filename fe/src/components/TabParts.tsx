import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { CaretRight, ChartLineUp, MagnifyingGlass } from 'phosphor-react-native';
import { useTheme } from '@/src/theme/ThemeProvider';
import { shadow } from '@/src/theme/elevation';

/**
 * The building blocks the MCQs and Video tabs (and their subject screens) share, so the two read as one product:
 * a shortcut card, a progress link, a search bar, a subject card with progress, a progress strip and filter pills.
 */

/** A shortcut to something related (Bookmarks, Downloaded videos). Full width, icon, title, one line of help. */
export function ShortcutCard({ icon, title, caption, onPress }: { icon: ReactNode; title: string; caption: string; onPress: () => void }) {
  const { color, type, space, radius } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${caption}`}
      style={({ pressed }) => [{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: color('bg/surface'), borderRadius: radius.lg, paddingHorizontal: space.md, opacity: pressed ? 0.94 : 1 }, shadow()]}
    >
      {icon}
      <View style={{ flex: 1 }}>
        <Text style={[type['type/h3'], { color: color('text/primary') }]}>{title}</Text>
        <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{caption}</Text>
      </View>
      <CaretRight size={18} color={color('text/tertiary')} />
    </Pressable>
  );
}

/** The blue "my progress" card that opens this area's graph. */
export function ProgressLink({ title, onPress }: { title: string; onPress: () => void }) {
  const { color, type, space, radius } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: color('accent/tint'), borderRadius: radius.lg, paddingHorizontal: space.md, opacity: pressed ? 0.94 : 1 })}
    >
      <ChartLineUp size={24} color={color('accent/default')} weight="duotone" />
      <Text style={[type['type/h3'], { color: color('accent/default'), flex: 1 }]}>{title}</Text>
      <CaretRight size={18} color={color('accent/default')} />
    </Pressable>
  );
}

/** A tappable search bar that opens a search. */
export function SearchBar({ placeholder, onPress }: { placeholder: string; onPress: () => void }) {
  const { color, type, space, radius } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="search"
      accessibilityLabel={placeholder}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: color('border/subtle'), backgroundColor: color('bg/surface'), paddingHorizontal: space.sm }}
    >
      <MagnifyingGlass size={18} color={color('text/tertiary')} />
      <Text style={[type['type/body-m'], { color: color('text/tertiary') }]}>{placeholder}</Text>
    </Pressable>
  );
}

/** Two tiles side by side, each half the width (CR-004 sections 10 and 11: Bookmarks | My progress). */
export function HalfTiles({ tiles }: { tiles: { icon: ReactNode; title: string; caption?: string; accent?: boolean; onPress: () => void }[] }) {
  const { color, type, space, radius } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space.sm }}>
      {tiles.map((t) => (
        <Pressable
          key={t.title}
          onPress={t.onPress}
          accessibilityRole="button"
          accessibilityLabel={t.caption ? `${t.title}. ${t.caption}` : t.title}
          style={({ pressed }) => [{ flex: 1, minHeight: 92, backgroundColor: t.accent ? color('accent/tint') : color('bg/surface'), borderRadius: radius.lg, padding: space.md, justifyContent: 'space-between', gap: space.xs, opacity: pressed ? 0.94 : 1 }, t.accent ? null : shadow()]}
        >
          {t.icon}
          <View>
            <Text style={[type['type/h3'], { color: t.accent ? color('accent/default') : color('text/primary') }]} numberOfLines={2}>{t.title}</Text>
            {t.caption ? <Text style={[type['type/caption'], { color: color('text/tertiary') }]} numberOfLines={2}>{t.caption}</Text> : null}
          </View>
        </Pressable>
      ))}
    </View>
  );
}

/** Subjects as square tiles, two per row (CR-004 sections 10 and 11). A tile opens the subject's chapters as rows. */
export function SubjectTileGrid({ items }: { items: { key: string; name: string; progress?: { done: number; total: number; unit: string }; label: string; onPress: () => void }[] }) {
  const { color, type, space, radius } = useTheme();
  // Exact square size from the measured width: flex + aspectRatio sized a lone tile (odd count) differently from a pair.
  const [width, setWidth] = useState(0);
  const tile = width > 0 ? Math.floor((width - space.sm) / 2) : 0;
  const rows: (typeof items)[] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return (
    <View style={{ gap: space.sm }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {tile > 0 && rows.map((row, ri) => (
        <View key={ri} style={{ flexDirection: 'row', gap: space.sm }}>
          {row.map((t) => {
            const pct = t.progress && t.progress.total > 0 ? Math.round((t.progress.done / t.progress.total) * 100) : 0;
            return (
              <Pressable
                key={t.key}
                onPress={t.onPress}
                accessibilityRole="button"
                accessibilityLabel={t.label}
                style={({ pressed }) => [{ width: tile, height: tile, backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.md, justifyContent: 'space-between', opacity: pressed ? 0.94 : 1 }, shadow()]}
              >
                <Text style={[type['type/h3'], { color: color('text/primary') }]} numberOfLines={3}>{t.name}</Text>
                {t.progress ? (
                  <View style={{ gap: 4 }}>
                    <View style={{ height: 5, borderRadius: 3, backgroundColor: color('bg/sunken') }}>
                      <View style={{ width: `${pct}%`, height: 5, borderRadius: 3, backgroundColor: color('semantic/success') }} />
                    </View>
                    <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{t.progress.done} / {t.progress.total} {t.progress.unit}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/**
 * Chapters as square tiles, two per row (CR additions S1): a number, the chapter name, a line or two of detail and an
 * optional state icon. A completed chapter gets a green edge. Same exact sizing as SubjectTileGrid.
 */
export function ChapterTileGrid({ items }: {
  items: { key: string; n?: number; title: string; lines: string[]; badge?: ReactNode; done?: boolean; cover?: ReactNode; label: string; onPress: () => void }[];
}) {
  const { color, type, space, radius } = useTheme();
  const [width, setWidth] = useState(0);
  const tile = width > 0 ? Math.floor((width - space.sm) / 2) : 0;
  const rows: (typeof items)[] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return (
    <View style={{ gap: space.sm }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {tile > 0 && rows.map((row, ri) => (
        <View key={ri} style={{ flexDirection: 'row', gap: space.sm }}>
          {row.map((t) => (
            <Pressable
              key={t.key}
              onPress={t.onPress}
              accessibilityRole="button"
              accessibilityLabel={t.label}
              style={({ pressed }) => [{ width: tile, height: tile, backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.sm + 2, justifyContent: 'space-between',
                borderWidth: t.done ? 1.5 : 0, borderColor: color('semantic/success'), overflow: 'hidden', opacity: pressed ? 0.94 : 1 }, shadow()]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 }}>
                {t.n != null ? (
                  <View style={{ minWidth: 28, height: 28, paddingHorizontal: 6, borderRadius: 14, backgroundColor: color('accent/tint'), alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={[type['type/caption'], { color: color('accent/default'), fontWeight: '700' }]}>{t.n}</Text>
                  </View>
                ) : <View />}
                {t.badge ?? null}
              </View>
              {t.cover ? <View style={{ borderRadius: radius.sm, overflow: 'hidden' }}>{t.cover}</View> : null}
              <Text style={[type['type/body-m-medium'], { color: t.done ? color('semantic/success') : color('text/primary') }]} numberOfLines={t.cover ? 2 : 3}>{t.title}</Text>
              <View style={{ gap: 2 }}>
                {t.lines.filter(Boolean).map((l) => (
                  <Text key={l} style={[type['type/caption'], { color: color('text/tertiary') }]} numberOfLines={1}>{l}</Text>
                ))}
              </View>
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}

export const SUBJECT_SKELETON_HEIGHT = 88;

/** A subject: icon, name, a progress bar and "done / total". `progress` is left off while it is unknown. */
export function SubjectCard({ icon, name, progress, onPress, label }: { icon: ReactNode; name: string; progress?: { done: number; total: number; unit: string }; onPress: () => void; label: string }) {
  const { color, type, space, radius } = useTheme();
  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [{ backgroundColor: color('bg/surface'), borderRadius: radius.lg, padding: space.md, gap: space.xs, opacity: pressed ? 0.94 : 1 }, shadow()]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        {icon}
        <Text style={[type['type/h3'], { color: color('text/primary'), flex: 1 }]}>{name}</Text>
        <CaretRight size={18} color={color('text/tertiary')} />
      </View>
      {progress ? (
        <>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: color('bg/sunken') }}>
            <View style={{ width: `${pct}%`, height: 6, borderRadius: 3, backgroundColor: color('semantic/success') }} />
          </View>
          <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{progress.done} / {progress.total} {progress.unit}</Text>
        </>
      ) : null}
    </Pressable>
  );
}

/** Under a subject's header: "6 / 20 modules completed" with its bar. */
export function ProgressStrip({ line, fraction }: { line: string; fraction: number }) {
  const { color, type, space } = useTheme();
  return (
    <View style={{ paddingHorizontal: space.md, marginTop: space.xs, gap: 6 }}>
      <Text style={[type['type/body-m-medium'], { color: color('semantic/success') }]}>{line}</Text>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: color('bg/sunken') }}>
        <View style={{ width: `${Math.round(fraction * 100)}%`, height: 6, borderRadius: 3, backgroundColor: color('semantic/success') }} />
      </View>
    </View>
  );
}

/**
 * The row of filter pills: under a subject's header, the views of the Tests tab, the Brain Hack categories.
 * `wrap` lets them flow onto a second line (so none hides off the edge); `inset` adds the screen's side padding
 * (leave it off when the parent already pads); `marginTop` sets the gap above.
 */
export function FilterPills<K extends string>({ options, value, onChange, wrap = false, inset = true, marginTop }: { options: { key: K; label: string }[]; value: K; onChange: (k: K) => void; wrap?: boolean; inset?: boolean; marginTop?: number }) {
  const { color, type, space, radius } = useTheme();
  const top = marginTop ?? space.sm;
  const pills = options.map((f) => {
    const on = f.key === value;
    return (
      <Pressable
        key={f.key}
        onPress={() => onChange(f.key)}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        style={{ minHeight: 36, paddingHorizontal: space.md, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: on ? color('accent/tint') : color('bg/surface'), borderWidth: 1, borderColor: on ? color('accent/default') : color('border/subtle') }}
      >
        <Text style={[type['type/caption'], { color: on ? color('accent/default') : color('text/secondary') }]}>{f.label}</Text>
      </Pressable>
    );
  });
  const pad = inset ? space.md : 0;
  if (wrap) return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: top, paddingHorizontal: pad }}>{pills}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginTop: top }} contentContainerStyle={{ paddingHorizontal: pad, gap: space.xs }}>
      {pills}
    </ScrollView>
  );
}
