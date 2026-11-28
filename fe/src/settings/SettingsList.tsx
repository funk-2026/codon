import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Platform, Pressable, Switch, Text, View } from 'react-native';
import { CaretRight, type Icon } from 'phosphor-react-native';
import { useTheme } from '@/src/theme/ThemeProvider';
import { shadow } from '@/src/theme/elevation';

const ICON_TILE = 34;

/** A titled group of settings rows on one card, with hairline dividers between rows (inset past the icon). */
export function SettingsGroup({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  const { color, type, space, radius } = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  if (rows.length === 0) return null;
  return (
    <View style={{ gap: space.xs }}>
      {title ? <Text style={[type['type/overline'], { color: color('text/tertiary'), paddingHorizontal: space.xs }]}>{title}</Text> : null}
      <View style={[{ backgroundColor: color('bg/surface'), borderRadius: radius.md, overflow: 'hidden' }, shadow()]}>
        {rows.map((row, i) => (
          <Fragment key={row.key ?? i}>
            {i > 0 ? <View style={{ height: 1, backgroundColor: color('border/subtle'), marginLeft: space.md + ICON_TILE + space.sm }} /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {footer ? <Text style={[type['type/caption'], { color: color('text/tertiary'), paddingHorizontal: space.xs }]}>{footer}</Text> : null}
    </View>
  );
}

type Tint = 'accent' | 'success' | 'warning' | 'danger' | 'neutral';

/**
 * One settings row: a coloured icon tile, label, optional caption, and a switch, value or chevron on the right.
 * `children` render under the row (e.g. reminder times). Tapping a row with a switch flips the switch.
 */
export function SettingsRow({ icon: Ico, tint = 'accent', label, caption, value, onPress, trailing, tone = 'default', disabled, children, accessibilityLabel }: {
  icon: Icon; tint?: Tint; label: string; caption?: string; value?: string; onPress?: () => void; trailing?: ReactNode;
  tone?: 'default' | 'danger'; disabled?: boolean; children?: ReactNode; accessibilityLabel?: string;
}) {
  const { color, type, space, radius } = useTheme();
  const t = tone === 'danger' ? 'danger' : tint;
  const fg = t === 'neutral' ? color('text/secondary') : t === 'accent' ? color('accent/default') : color(`semantic/${t}`);
  const bg = t === 'neutral' ? color('bg/sunken') : t === 'accent' ? color('accent/tint') : color(`semantic/${t}-tint`);
  const body = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View style={{ width: ICON_TILE, height: ICON_TILE, borderRadius: radius.sm, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
          <Ico size={19} color={fg} weight="fill" />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[type['type/body-m-medium'], { color: tone === 'danger' ? color('semantic/danger') : color('text/primary') }]}>{label}</Text>
          {caption ? <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{caption}</Text> : null}
        </View>
        {value ? <Text style={[type['type/body-m'], { color: color('text/tertiary') }]} numberOfLines={1}>{value}</Text> : null}
        {trailing ?? (onPress ? <CaretRight size={16} color={color('text/tertiary')} weight="bold" /> : null)}
      </View>
      {children ? <View style={{ marginLeft: ICON_TILE + space.sm, marginTop: space.sm }}>{children}</View> : null}
    </>
  );
  const pad = { paddingHorizontal: space.md, paddingVertical: space.sm + 2, minHeight: 60, justifyContent: 'center' } as const;
  if (!onPress) return <View style={[pad, disabled ? { opacity: 0.5 } : null]}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [pad, { backgroundColor: pressed ? color('bg/sunken') : 'transparent', opacity: disabled ? 0.5 : 1 }]}
    >
      {body}
    </Pressable>
  );
}

/** The app's switch: native look on each platform, accent colour when on. */
export function AppSwitch({ value, onValueChange, disabled, accessibilityLabel }: { value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean; accessibilityLabel: string }) {
  const { color } = useTheme();
  return (
    <Switch
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      trackColor={{ false: color('border/strong'), true: color('accent/default') }}
      ios_backgroundColor={color('border/strong')}
      // iOS keeps its own white thumb with a shadow; Android needs an explicit one.
      thumbColor={Platform.OS === 'android' ? (value ? '#FFFFFF' : '#F4F5F7') : undefined}
    />
  );
}
