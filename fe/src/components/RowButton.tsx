import { Pressable, Text } from 'react-native';
import { useTheme } from '@/src/theme/ThemeProvider';

/**
 * A small filled button that sits at the end of a list row ("Edit", "Delete"). The tap area is at least 44 points
 * high even though the pill looks smaller.
 */
export function RowButton({ label, onPress, tone = 'neutral', accessibilityLabel, disabled }: {
  label: string;
  onPress: () => void;
  tone?: 'neutral' | 'danger';
  accessibilityLabel?: string;
  disabled?: boolean;
}) {
  const { color, type, space, radius } = useTheme();
  const danger = tone === 'danger';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={{ top: 8, bottom: 8 }}
      style={({ pressed }) => ({
        minHeight: 36,
        minWidth: 64,
        paddingHorizontal: space.sm,
        borderRadius: radius.sm,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: danger ? color('semantic/danger') : color('accent/tint'),
        opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
      })}
    >
      <Text style={[type['type/body-m-medium'], { color: danger ? '#FFFFFF' : color('accent/default') }]}>{label}</Text>
    </Pressable>
  );
}
