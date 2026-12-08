import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, type ColorValue, type TextStyle } from 'react-native';
import { Fonts } from '@/constants/theme';
import { adjustEditorSize, nextEditorFont, type EditorView, type InlineFormat, type SelectionAction, type SelectionUnit } from './editor-format';

export type EditorToolbarPalette = { background: ColorValue; border: ColorValue; text: ColorValue };

type Action = { label: string; short: string; run: () => void; disabled?: boolean };
export function getEditorViewStyle(view: EditorView, baseSize: number, baseHeight: number): TextStyle {
  const fontFamily = view.font === 'sans' ? Fonts.sans : view.font === 'serif' ? Fonts.serif : view.font === 'mono' ? Fonts.mono : undefined;
  return { ...(fontFamily ? { fontFamily } : {}), fontSize: baseSize + view.offset, lineHeight: baseHeight + view.offset * 1.4 };
}

export function EditorToolbar({ palette, view, onView, onInline, actions = [], editable = true, onUndo, onSelect, onClipboard }: {
  palette: EditorToolbarPalette; view: EditorView; onView: (view: EditorView) => void; onInline: (kind: InlineFormat) => void;
  actions?: Action[]; editable?: boolean; onUndo?: () => void;
  onSelect: (unit: SelectionUnit) => void; onClipboard: (action: SelectionAction) => void;
}) {
  const [section, setSection] = useState<'writing' | 'selection' | 'more'>('writing');
  const back: Action = { label: 'Back to writing tools', short: 'Back', run: () => setSection('writing') };
  const controls: Action[] = section === 'selection' ? [
    back,
    { label: 'Select current line', short: 'Line', run: () => onSelect('line') },
    { label: 'Select current paragraph', short: 'Paragraph', run: () => onSelect('paragraph') },
    { label: 'Copy selected text', short: 'Copy', run: () => onClipboard('copy') },
    { label: 'Cut selected text', short: 'Cut', run: () => onClipboard('cut'), disabled: !editable },
  ] : section === 'more' ? [
    back,
    ...actions,
    { label: 'Decrease editor text size', short: 'A−', run: () => onView({ ...view, offset: adjustEditorSize(view.offset, -1) }), disabled: view.offset <= -2 },
    { label: 'Increase editor text size', short: 'A+', run: () => onView({ ...view, offset: adjustEditorSize(view.offset, 1) }), disabled: view.offset >= 6 },
    { label: 'Editor font: ' + view.font + '. Change font', short: ({ default: 'Font', sans: 'Sans', serif: 'Serif', mono: 'Mono' })[view.font], run: () => onView({ ...view, font: nextEditorFont(view.font) }) },
  ] : [
    { label: 'Open selection tools', short: 'Select', run: () => setSection('selection') },
    { label: 'Bold', short: 'B', run: () => onInline('bold'), disabled: !editable },
    { label: 'Italic', short: 'I', run: () => onInline('italic'), disabled: !editable },
    { label: 'Undo last formatting edit or cut', short: 'Undo', run: onUndo ?? (() => {}), disabled: !editable || !onUndo },
    { label: 'More writing tools', short: 'More', run: () => setSection('more') },
  ];
  return <ScrollView horizontal style={[styles.bar, { backgroundColor: palette.background, borderColor: palette.border }]} showsHorizontalScrollIndicator keyboardShouldPersistTaps="always" key={section} accessibilityLabel={section === 'selection' ? 'Selection tools' : section === 'more' ? 'More writing tools; scroll for all' : 'Writing tools'} contentContainerStyle={styles.row}>
    {controls.map(({ label, short, run, disabled }) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={run} style={({ pressed }) => [styles.button, { opacity: disabled ? 0.45 : pressed ? 0.6 : 1 }]}>
      <Text style={{ color: palette.text, fontFamily: Fonts.sansSemiBold }}>{short}</Text>
    </Pressable>)}
  </ScrollView>;
}

const styles = StyleSheet.create({
  bar: { flexGrow: 0, flexShrink: 0, minHeight: 46, maxHeight: 46, marginHorizontal: 8, marginVertical: 4, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  row: { alignItems: 'center', paddingHorizontal: 8 },
  button: { minWidth: 44, minHeight: 44, paddingHorizontal: 8, justifyContent: 'center', alignItems: 'center' },
});
