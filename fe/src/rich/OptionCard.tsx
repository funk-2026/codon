import React from 'react';
import { Pressable, StyleProp, Text, View, ViewStyle } from 'react-native';
import { Check, X as XIcon } from 'phosphor-react-native';
import { useTheme } from '@/src/theme/ThemeProvider';
import type { MediaMap } from './ast';
import { RichContent } from './RichContent';
import { plainText } from './parse';

export type OptionState = 'idle' | 'selected' | 'correct' | 'wrong' | 'missed' | 'struck';

export type OptionCardProps = {
  letter: string;
  value: string;
  format?: string;
  media?: MediaMap;
  state?: OptionState;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Screen-reader name for the long-press action (e.g. "Cross out option B"). */
  longPressLabel?: string;
  disabled?: boolean;
  /** Percent of students who chose this option, shown on the right once the answer is revealed. */
  share?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/**
 * One answer option (FE-1.6). Handles text-only, image-only and mixed options;
 * grows with its content (no fixed height, no clipping). State is conveyed by
 * an icon + label as well as colour, so it survives colour-blindness/greyscale.
 */
export function OptionCard({ letter, value, format, media, state = 'idle', onPress, onLongPress, longPressLabel, disabled, share, style, testID }: OptionCardProps) {
  const { color, type, space, radius } = useTheme();

  const palette = {
    idle: { bg: color('bg/surface'), border: color('border/subtle'), badgeBg: color('bg/sunken'), badgeFg: color('text/secondary'), bw: 1.5 },
    selected: { bg: color('accent/tint'), border: color('accent/default'), badgeBg: color('accent/default'), badgeFg: color('accent/on-accent'), bw: 2 },
    correct: { bg: color('semantic/success-tint'), border: color('semantic/success'), badgeBg: color('semantic/success'), badgeFg: color('text/inverse'), bw: 2 },
    wrong: { bg: color('semantic/danger-tint'), border: color('semantic/danger'), badgeBg: color('semantic/danger'), badgeFg: color('text/inverse'), bw: 2 },
    missed: { bg: color('semantic/success-tint'), border: color('semantic/success'), badgeBg: color('semantic/success'), badgeFg: color('text/inverse'), bw: 1.5 },
    struck: { bg: color('bg/sunken'), border: color('border/subtle'), badgeBg: color('bg/sunken'), badgeFg: color('text/tertiary'), bw: 1.5 },
  }[state];

  const stateLabel = { idle: '', selected: 'selected', correct: 'correct answer', wrong: 'your answer, incorrect', missed: 'correct answer', struck: 'crossed out' }[state];
  const a11y = `Option ${letter}. ${plainText(value, format) || 'image'}${stateLabel ? `. ${stateLabel}` : ''}${share != null ? `. ${share} percent chose this` : ''}`;

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityActions={onLongPress && !disabled ? [{ name: 'longpress', label: longPressLabel ?? 'More actions' }] : undefined}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'longpress' && onLongPress?.()}
      disabled={disabled || !onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: state === 'selected', disabled: !!disabled }}
      accessibilityLabel={a11y}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'flex-start',
          // CR-004 section 8: no card or box around an option. An idle option is plain text on the page with a hairline
          // under it; a chosen, right or wrong option keeps a light tint so the answer still reads at a glance.
          backgroundColor: state === 'idle' || state === 'struck' ? 'transparent' : palette.bg,
          borderRadius: state === 'idle' || state === 'struck' ? 0 : radius.sm,
          borderBottomWidth: state === 'idle' || state === 'struck' ? 0.5 : 0,
          borderColor: color('border/subtle'),
          paddingVertical: space.sm,
          paddingHorizontal: state === 'idle' || state === 'struck' ? 0 : space.xs,
          minHeight: 52,
          gap: space.sm,
          opacity: pressed ? 0.94 : 1,
        },
        style,
      ]}
    >
      <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: palette.badgeBg, alignItems: 'center', justifyContent: 'center' }}>
        {state === 'correct' || state === 'missed' ? (
          <Check size={16} weight="bold" color={palette.badgeFg} />
        ) : state === 'wrong' ? (
          <XIcon size={16} weight="bold" color={palette.badgeFg} />
        ) : (
          <Text style={[type['type/body-m-medium'], { color: palette.badgeFg }]}>{letter}</Text>
        )}
      </View>
      <View style={{ flex: 1, justifyContent: 'center', minHeight: 28, opacity: state === 'struck' ? 0.45 : 1 }}>
        <RichContent
          value={value}
          format={format}
          media={media}
          variant="option"
          imageMaxHeight={220}
          // While the option is selectable a tap must select it, not open a lightbox.
          // Read-only options (review, previews) let the image open full screen.
          disableLightbox={!!onPress}
          color={state === 'struck' ? color('text/tertiary') : undefined}
        />
      </View>
      {share != null ? <Text style={[type['type/caption'], { color: palette.badgeBg === color('bg/sunken') ? color('text/tertiary') : palette.border, alignSelf: 'center' }]}>{share}%</Text> : null}
    </Pressable>
  );
}
