import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { CaretDown, Check } from 'phosphor-react-native';
import { useTheme } from '@/src/theme/ThemeProvider';
import { shadow } from '@/src/theme/elevation';
import { kvGet, kvSet } from '@/src/storage/kv';
import type { MediaView } from '@/src/rich/ast';
import { RoundIcon } from '@/src/structure/RoundIcon';
import { BottomSheet } from './BottomSheet';
import { gridColumns, SORT_OPTIONS, type SortKey } from './structureSort';

export type StructureCard = {
  key: string;
  name: string;
  icon?: MediaView | null;
  done: number;
  total: number;
  /** "modules" on Video, "questions" on QBank (CR6). */
  unit: string;
  /** Hide the count line while it is still loading. */
  pending?: boolean;
  /** A small state mark in the top panel's corner (done, paused, locked). */
  badge?: ReactNode;
  label: string;
  onPress: () => void;
};

const fmt = (n: number) => n.toLocaleString('en-IN');

/**
 * The Video and QBank tile (CR6): a lighter top panel with the round icon, then the name in bold, the
 * "done / total unit" line and a thin progress bar. Two per row on a phone, three or four on a tablet.
 */
export function StructureCardGrid({ items }: { items: StructureCard[] }) {
  const { color, type, space } = useTheme();
  const [width, setWidth] = useState(0);
  const cols = gridColumns(width);
  const gap = space.sm;
  const tile = width > 0 ? Math.floor((width - gap * (cols - 1)) / cols) : 0;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
      {tile > 0 &&
        items.map((t) => {
          const pct = t.total > 0 ? Math.min(100, Math.round((t.done / t.total) * 100)) : 0;
          return (
            <Pressable
              key={t.key}
              onPress={t.onPress}
              accessibilityRole="button"
              accessibilityLabel={t.label}
              style={({ pressed }) => [{ width: tile, borderRadius: 12, backgroundColor: color('bg/surface'), overflow: 'hidden', opacity: pressed ? 0.94 : 1 }, shadow()]}
            >
              <View style={{ height: 84, backgroundColor: color('bg/sunken'), alignItems: 'center', justifyContent: 'center' }}>
                <RoundIcon media={t.icon} name={t.name} size={56} />
                {t.badge ? <View style={{ position: 'absolute', top: 8, right: 8 }}>{t.badge}</View> : null}
              </View>
              <View style={{ padding: space.sm + 2, gap: 2, minHeight: 92, justifyContent: 'space-between' }}>
                <View style={{ gap: 2 }}>
                  <Text style={[type['type/body-m-medium'], { color: color('text/primary'), fontWeight: '700' }]} numberOfLines={2}>{t.name}</Text>
                  <Text style={[type['type/caption'], { color: color('text/tertiary') }]} numberOfLines={1}>
                    {t.pending ? ' ' : `${fmt(t.done)} / ${fmt(t.total)} ${t.unit}`}
                  </Text>
                </View>
                <View style={{ height: 4, borderRadius: 2, backgroundColor: color('bg/sunken'), marginTop: space.xs }}>
                  <View style={{ width: `${pct}%`, height: 4, borderRadius: 2, backgroundColor: color('accent/default') }} />
                </View>
              </View>
            </Pressable>
          );
        })}
    </View>
  );
}

/** The "Sort by" choice, remembered per tab on this device. */
export function useSortPref(tab: string): [SortKey, (k: SortKey) => void] {
  const [key, setKey] = useState<SortKey>('default');
  useEffect(() => {
    kvGet<SortKey>(`sort:${tab}`, 'default').then((k) => setKey(SORT_OPTIONS.some((o) => o.key === k) ? k : 'default')).catch(() => {});
  }, [tab]);
  return [key, (k) => { setKey(k); void kvSet(`sort:${tab}`, k).catch(() => {}); }];
}

/** "SUBJECTS          Sort by Default ⌄" above a grid (CR6). */
export function SortBar({ title = 'SUBJECTS', value, onChange }: { title?: string; value: SortKey; onChange: (k: SortKey) => void }) {
  const { color, type, space } = useTheme();
  const [open, setOpen] = useState(false);
  const label = SORT_OPTIONS.find((o) => o.key === value)?.label ?? 'Default';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.xs }}>
      <Text style={[type['type/overline'], { color: color('text/tertiary'), flex: 1 }]}>{title}</Text>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`Sort by ${label}`} style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: space.sm }}>
        <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>Sort by</Text>
        <Text style={[type['type/caption'], { color: color('text/primary'), fontWeight: '700' }]}>{label}</Text>
        <CaretDown size={12} color={color('text/primary')} weight="bold" />
      </Pressable>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title="Sort by">
        <View style={{ paddingBottom: space.md }}>
          {SORT_OPTIONS.map((o) => (
            <Pressable key={o.key} onPress={() => { onChange(o.key); setOpen(false); }} accessibilityRole="radio" accessibilityState={{ selected: o.key === value }} style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[type['type/body-l'], { color: color('text/primary'), flex: 1 }]}>{o.label}</Text>
              {o.key === value ? <Check size={20} color={color('accent/default')} weight="bold" /> : null}
            </Pressable>
          ))}
        </View>
      </BottomSheet>
    </View>
  );
}
