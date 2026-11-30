import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { SvgUri } from 'react-native-svg';
import { useTheme } from '@/src/theme/ThemeProvider';
import type { MediaView } from '@/src/rich/ast';

/**
 * A subject's or chapter's round icon (CR6): the uploaded PNG, JPG or SVG inside a circle, or the first letter of the
 * name when there is none. The artwork sits in the middle 70% of the circle, as creators are asked to draw it.
 */
export function RoundIcon({ media, name, size = 56, tone = 'accent' }: { media?: MediaView | null; name: string; size?: number; tone?: 'accent' | 'surface' }) {
  const { color, type } = useTheme();
  const inner = Math.round(size * 0.7);
  const letter = (name.trim()[0] ?? '?').toUpperCase();
  const bg = tone === 'accent' ? color('accent/tint') : color('bg/surface');
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}
    >
      {media?.url ? (
        media.mime === 'image/svg+xml' ? (
          <SvgUri uri={media.url} width={inner} height={inner} />
        ) : (
          <Image source={{ uri: media.thumb_url || media.url }} style={{ width: inner, height: inner }} contentFit="contain" />
        )
      ) : (
        <Text style={[type['type/h2'], { color: color('accent/default'), fontSize: Math.round(size * 0.42), lineHeight: Math.round(size * 0.5) }]}>{letter}</Text>
      )}
    </View>
  );
}
