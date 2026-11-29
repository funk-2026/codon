import { Pressable } from 'react-native';
import { PencilSimple, Trash } from 'phosphor-react-native';
import { useTheme } from '@/src/theme/ThemeProvider';

const ICONS = { edit: PencilSimple, delete: Trash } as const;

/**
 * An icon button at the end of a list row: a pencil for Edit, a bin for Delete. The tap area is 44 points;
 * `label` is what screen readers say ("Delete Neural tube defects").
 */
export function RowButton({ icon, label, onPress, disabled }: {
  icon: keyof typeof ICONS;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { color, radius } = useTheme();
  const danger = icon === 'delete';
  const Icon = ICONS[icon];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: radius.md,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: danger ? color('semantic/danger-tint') : color('accent/tint'),
        opacity: disabled ? 0.5 : pressed ? 0.7 : 1,
      })}
    >
      <Icon size={22} color={danger ? color('semantic/danger') : color('accent/default')} weight="bold" />
    </Pressable>
  );
}
