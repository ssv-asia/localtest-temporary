import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export function isAccountHandleDrag(dx: number, dy: number) {
  return dy >= 10 && dy > Math.abs(dx) * 1.35;
}

export function shouldDismissAccountDrag(dx: number, dy: number, vy: number) {
  return isAccountHandleDrag(dx, dy) && (dy >= 70 || (dy >= 28 && vy >= 0.65));
}

export function AccountSheetFrame({ visible, style, handleStyle, closeColor, onClose, children }: {
  visible: boolean;
  style: StyleProp<ViewStyle>;
  handleStyle: StyleProp<ViewStyle>;
  closeColor: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const offset = useRef(new Animated.Value(0)).current;
  useLayoutEffect(() => {
    if (visible) {
      offset.stopAnimation();
      offset.setValue(0);
    }
  }, [offset, visible]);
  const grab = useMemo(() => {
    const reset = () => Animated.timing(offset, { toValue: 0, duration: 150, useNativeDriver: true }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => isAccountHandleDrag(g.dx, g.dy),
      onPanResponderGrant: () => offset.stopAnimation(),
      onPanResponderMove: (_, g) => offset.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (shouldDismissAccountDrag(g.dx, g.dy, g.vy)) onClose();
        else reset();
      },
      onPanResponderTerminate: reset,
    });
  }, [offset, onClose]);

  if (Platform.OS !== 'ios') return <View style={style}><View style={handleStyle} />{children}</View>;

  return <Animated.View style={[style, { transform: [{ translateY: offset }] }]}>
    <View testID="ios-account-drag-handle" {...grab.panHandlers}>
      <Pressable testID="ios-account-close" accessibilityRole="button" accessibilityLabel="Close account sheet"
        accessibilityHint="You can also drag this handle down to close." onPress={onClose} style={styles.grab}>
        <View style={[handleStyle, styles.mark]} />
        <Ionicons name="close" size={21} color={closeColor} style={styles.close} accessible={false} />
      </Pressable>
    </View>
    {children}
  </Animated.View>;
}

const styles = StyleSheet.create({
  grab: { minHeight: 44, marginTop: -12, justifyContent: 'center', alignItems: 'center' },
  mark: { marginBottom: 0 },
  close: { position: 'absolute', right: 2 },
});
