import React, { useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/src/theme/ThemeProvider';

export type BottomSheetProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  /** Sheet grows with content up to this fraction of the screen, then scrolls. */
  maxHeightPct?: number;
  /** Disable backdrop-tap / back-button dismissal (e.g. while submitting). */
  dismissable?: boolean;
  testID?: string;
};

/**
 * Standard bottom sheet: dimmed backdrop, handle, optional title, scrollable
 * body, keyboard-aware, hardware-back dismisses. One implementation for every
 * sheet in the app (palette, submit, report, filters, pickers).
 */
export function BottomSheet({ visible, onClose, title, children, maxHeightPct = 0.85, dismissable = true, testID }: BottomSheetProps) {
  const { color, type, space, radius } = useTheme();
  const insets = useSafeAreaInsets();
  const androidLift = useAndroidKeyboardOverlap(visible);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={dismissable ? onClose : undefined} statusBarTranslucent>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        onLayout={androidLift.onLayout}
        style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: androidLift.overlap }}
      >
        <Pressable
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.4)' }}
          onPress={dismissable ? onClose : undefined}
          accessibilityLabel="Close"
          accessibilityRole="button"
        />
        <View
          testID={testID}
          style={{
            backgroundColor: color('bg/surface'),
            borderTopLeftRadius: radius.lg,
            borderTopRightRadius: radius.lg,
            // On a tablet the sheet is a centred card rather than a full-width strip.
            width: '100%',
            maxWidth: 600,
            alignSelf: 'center',
            paddingTop: space.sm,
            paddingBottom: androidLift.overlap > 0 ? space.md : space.lg + insets.bottom,
            maxHeight: `${Math.round(maxHeightPct * 100)}%`,
          }}
        >
          <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: color('border/strong'), alignSelf: 'center' }} />
          {title ? (
            <Text accessibilityRole="header" style={[type['type/h3'], { color: color('text/primary'), marginTop: space.md, paddingHorizontal: space.lg }]}>
              {title}
            </Text>
          ) : null}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space.md }}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Android: with edge-to-edge (always on in this SDK) a full-screen Modal is often not resized for the keyboard, so the
 * sheet stayed under it. Measure how far the keyboard actually covers the modal and lift by exactly that. When the
 * system does resize the window, the overlap is 0 and nothing moves twice. iOS uses KeyboardAvoidingView.
 */
function useAndroidKeyboardOverlap(visible: boolean) {
  const [height, setHeight] = useState(0);
  const [kbTop, setKbTop] = useState<number | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'android' || !visible) return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => setKbTop(e.endCoordinates.screenY));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKbTop(null));
    return () => { show.remove(); hide.remove(); setKbTop(null); };
  }, [visible]);
  const overlap = Platform.OS === 'android' && kbTop != null && height > 0 ? Math.max(0, Math.round(height - kbTop)) : 0;
  return {
    overlap,
    onLayout: (e: { nativeEvent: { layout: { height: number } } }) => {
      // Padding sits inside the box, so lifting never changes this height. A resized window shrinks it, giving overlap 0.
      if (Platform.OS === 'android') setHeight(e.nativeEvent.layout.height);
    },
  };
}
