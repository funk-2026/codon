import { KeyboardAvoidingView, Platform, StyleProp, View, ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { useTheme } from '@/src/theme/ThemeProvider';

/** Tab screens: the tab bar already pads the bottom safe area, so only pad the top and sides. */
export const TAB_EDGES: Edge[] = ['top', 'left', 'right'];

export type ScreenProps = {
  children: React.ReactNode;
  /** Use the warm wellness background instead of the canvas (Support section). */
  wellness?: boolean;
  edges?: Edge[];
  style?: StyleProp<ViewStyle>;
  /** A form screen: lifts the content above the keyboard so the field being typed in stays visible. */
  keyboard?: boolean;
  /** Use the whole width on a tablet (video, carousels, paged screens). Otherwise content is a centred column. */
  wide?: boolean;
};

/** On a tablet, reading screens become a centred column this wide so lines and buttons keep a phone-like length. */
export const READING_MAX_WIDTH = 760;
/** The main tabs (Home, MCQs, Video, Tests) use more of a tablet: grids add columns up to this width. */
export const TAB_MAX_WIDTH = 1040;
/** Spread into a tab's scroll content style: centred, capped at TAB_MAX_WIDTH on a tablet. */
export const tabContentWidth = { width: '100%', maxWidth: TAB_MAX_WIDTH, alignSelf: 'center' } as const;

/** Base container for every full screen: safe area + themed background. */
export function Screen({ children, wellness, edges, style, keyboard, wide }: ScreenProps) {
  const { color } = useTheme();
  const body = wide ? children : <View style={{ flex: 1, width: '100%', maxWidth: READING_MAX_WIDTH, alignSelf: 'center' }}>{children}</View>;
  return (
    <SafeAreaView
      edges={edges}
      style={[{ flex: 1, backgroundColor: color(wellness ? 'wellness/bg' : 'bg/canvas') }, style]}
    >
      {keyboard ? (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          {body}
        </KeyboardAvoidingView>
      ) : (
        body
      )}
    </SafeAreaView>
  );
}
