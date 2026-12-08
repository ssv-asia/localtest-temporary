import type { ReactNode } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import { useIosComposerInset } from '@/features/chat/ios-composer-inset';

/** One measured viewport per native editor window. TextInput itself owns vertical edit scrolling. */
export function EditorKeyboardViewport({ children, safeBottom, style, legacyBottom = 0, restingGap = 8 }: {
  children: ReactNode; safeBottom: number; style?: StyleProp<ViewStyle>; legacyBottom?: number; restingGap?: number;
}) {
  if (Platform.OS !== 'ios') {
    return <View style={[{ flex: 1 }, style, { paddingBottom: legacyBottom }]}>{children}</View>;
  }
  return <MeasuredEditorView safeBottom={safeBottom} style={style} restingGap={restingGap}>{children}</MeasuredEditorView>;
}

function MeasuredEditorView({ children, safeBottom, style, restingGap }: { children: ReactNode; safeBottom: number; style?: StyleProp<ViewStyle>; restingGap: number }) {
  const keyboard = useIosComposerInset(safeBottom);
  return <View ref={keyboard.rootRef} onLayout={keyboard.measure} collapsable={false}
    style={[{ flex: 1, minHeight: 0 }, style, { paddingBottom: keyboard.docked ? keyboard.bottom + 8 : Math.max(safeBottom, restingGap) }]}>
    {children}
  </View>;
}
