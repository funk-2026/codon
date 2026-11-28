import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Drop, Timer, Wind, type Icon } from 'phosphor-react-native';
import { useToast } from '@/src/components';
import { useTheme } from '@/src/theme/ThemeProvider';
import { AppSwitch, SettingsRow } from '@/src/settings/SettingsList';
import { REMINDERS, getReminder, hourLabel, setReminder, toggleHour, type ReminderKind, type ReminderState } from './reminders';

const ICON: Record<ReminderKind, { icon: Icon; tint: 'accent' | 'success' | 'warning' }> = {
  practice: { icon: Timer, tint: 'warning' },
  water: { icon: Drop, tint: 'accent' },
  breathing: { icon: Wind, tint: 'success' },
};

/** A settings row for one daily reminder: on or off, and one or more times of day. Sits inside a SettingsGroup. */
export function ReminderRow({ kind }: { kind: ReminderKind }) {
  const { color, type, space, radius } = useTheme();
  const { show } = useToast();
  const cfg = REMINDERS[kind];
  const [state, setState] = useState<ReminderState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getReminder(kind).then(setState).catch(() => setState({ enabled: false, hours: [cfg.hours[0]] }));
  }, [kind, cfg.hours]);

  const apply = async (next: ReminderState) => {
    setBusy(true);
    try {
      const r = await setReminder(kind, next);
      if (r === 'ok') {
        setState(next);
        if (next.enabled) show(`Reminder set for ${next.hours.map(hourLabel).join(', ')}`, 'success');
      } else {
        show(r === 'denied' ? 'Allow notifications for Codon in your phone’s settings to get reminders.' : 'Reminders aren’t available on this device.', 'error');
      }
    } catch {
      show('Couldn’t update the reminder. Try again.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;
  return (
    <SettingsRow
      icon={ICON[kind].icon}
      tint={ICON[kind].tint}
      label={cfg.label}
      caption={state.enabled ? `Every day at ${state.hours.map(hourLabel).join(', ')}` : cfg.off}
      trailing={<AppSwitch value={state.enabled} disabled={busy} onValueChange={(v) => void apply({ ...state, enabled: v })} accessibilityLabel={cfg.label} />}
    >
      {state.enabled ? (
        <View style={{ flexDirection: 'row', gap: space.xs, flexWrap: 'wrap' }}>
          {cfg.hours.map((h) => {
            const on = state.hours.includes(h);
            return (
              <Pressable
                key={h}
                onPress={() => void apply(toggleHour(state, h))}
                disabled={busy}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${on ? 'Stop reminding' : 'Remind me'} at ${hourLabel(h)}`}
                style={{ minHeight: 34, paddingHorizontal: space.sm + 2, borderRadius: radius.pill, justifyContent: 'center', borderWidth: 1, borderColor: on ? color('accent/default') : color('border/subtle'), backgroundColor: on ? color('accent/default') : 'transparent' }}
              >
                <Text style={[type['type/caption'], { color: on ? color('accent/on-accent') : color('text/secondary'), fontWeight: '600' }]}>{hourLabel(h)}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </SettingsRow>
  );
}
