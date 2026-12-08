import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Alert, Keyboard, Platform, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { EditorToolbar, getEditorViewStyle, type EditorToolbarPalette } from '@/features/writing/editor-toolbar';
import { applyEditorClipboardAction, defaultEditorView, expandEditorSelection, normalizeEditorSelection, type SelectionAction, toggleInline, toggleLinePrefix, type EditorSelection, type InlineFormat } from '@/features/writing/editor-format';

type Props = Pick<TextInputProps, 'style' | 'placeholder' | 'placeholderTextColor' | 'textAlignVertical' | 'editable'> & {
  value: string;
  documentKey?: string;
  toolbarPalette: EditorToolbarPalette;
  onChangeText: (value: string) => void;
};

export interface DocumentEditorHandle {
  flush: () => void;
}

/** Keep each keystroke local to the editor instead of rerendering the entire chat. */
export const DocumentEditorInput = forwardRef<DocumentEditorHandle, Props>(function DocumentEditorInput(
  { value, documentKey, toolbarPalette, onChangeText, ...inputProps }, ref,
) {
  const [draft, setDraft] = useState(value);
  const [view, setView] = useState(defaultEditorView);
  const [selection, setSelection] = useState<EditorSelection | undefined>(undefined);
  const caret = useRef<EditorSelection>({ start: 0, end: 0 });
  const input = useRef<TextInput>(null);
  const undo = useRef<{ text: string; selection: EditorSelection; after: string } | null>(null);
  const draftRef = useRef(value);
  const mounted = useRef(true);
  const currentDocumentKey = useRef(documentKey);
  currentDocumentKey.current = documentKey;
  const editAllowed = useRef(inputProps.editable !== false);
  editAllowed.current = inputProps.editable !== false;
  const pendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!pendingRef.current && value !== draftRef.current) {
      undo.current = null;
      draftRef.current = value;
      setDraft(value);
    }
  }, [value]);

  const flush = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (!pendingRef.current) return;
    pendingRef.current = false;
    onChangeText(draftRef.current);
  }, [onChangeText]);
  useImperativeHandle(ref, () => ({ flush }), [flush]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!selection) return;
    const release = setTimeout(() => setSelection(undefined), 180);
    return () => clearTimeout(release);
  }, [selection]);
  useEffect(() => flush, [flush]);

  const { style, ...rest } = inputProps;
  const base = StyleSheet.flatten(style) ?? {};
  const update = (next: string) => {
    draftRef.current = next;
    pendingRef.current = true;
    setDraft(next);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flush, 180);
  };
  const focusSelection = (next: EditorSelection) => {
    caret.current = next;
    setSelection(next);
    input.current?.focus();
  };
  const format = (kind: InlineFormat) => {
    const text = draftRef.current;
    const before = caret.current;
    const next = toggleInline(text, before, kind);
    undo.current = { text, selection: before, after: next.text };
    update(next.text);
    focusSelection(next.selection);
  };
  const formatLine = (kind: Parameters<typeof toggleLinePrefix>[2]) => {
    const text = draftRef.current;
    const before = caret.current;
    const next = toggleLinePrefix(text, before.start, kind);
    undo.current = { text, selection: before, after: next.text };
    update(next.text);
    focusSelection({ start: next.caret, end: next.caret });
  };
  const useClipboard = async (action: SelectionAction) => {
    const original = draftRef.current;
    const result = await applyEditorClipboardAction(action, original, caret.current, {
      writeClipboard: Clipboard.setStringAsync,
      isCurrent: (text, span) => {
        const current = normalizeEditorSelection(draftRef.current, caret.current);
        return mounted.current && currentDocumentKey.current === documentKey && editAllowed.current && draftRef.current === text && current.start === span.start && current.end === span.end;
      },
      applyCut: (next, span) => {
        undo.current = { text: original, selection: span, after: next };
        update(next);
        focusSelection({ start: span.start, end: span.start });
      },
    });
    if (!mounted.current || currentDocumentKey.current !== documentKey) return;
    if (result === 'empty') Alert.alert('Select text first', 'Tap Line or Paragraph, or select text in the editor.');
    if (result === 'failed') Alert.alert('Could not copy text', 'Your document was not changed.');
    if (result === 'changed') Alert.alert('Copied, not cut', 'The document or selection changed before cut finished.');
  };
  const canUndo = undo.current?.after === draft;
  return (
    <View style={{ flex: base.flex, flexShrink: base.flexShrink, minHeight: 0, height: base.maxHeight }}>
      {/* Keep all actions above the editable viewport, including floating keyboards. */}
      <EditorToolbar palette={toolbarPalette} view={view} onView={setView} onInline={format} onSelect={(unit) => focusSelection(expandEditorSelection(draftRef.current, caret.current, unit))} onClipboard={(action) => { void useClipboard(action); }} actions={[
        { label: 'Heading', short: 'H', run: () => formatLine('heading'), disabled: inputProps.editable === false },
        { label: 'Bulleted list', short: 'List', run: () => formatLine('bullet'), disabled: inputProps.editable === false },
        { label: 'Numbered list', short: '1.', run: () => formatLine('number'), disabled: inputProps.editable === false },
        { label: 'Checklist', short: 'Task', run: () => formatLine('task'), disabled: inputProps.editable === false },
        { label: 'Quote', short: 'Quote', run: () => formatLine('quote'), disabled: inputProps.editable === false },
        { label: 'Hide keyboard', short: 'Hide', run: () => Keyboard.dismiss() },
      ]} editable={inputProps.editable !== false} onUndo={canUndo ? () => {
        const snapshot = undo.current;
        if (!snapshot || snapshot.after !== draftRef.current) return;
        undo.current = null;
        update(snapshot.text);
        focusSelection(snapshot.selection);
      } : undefined} />
      <TextInput
        {...rest}
        ref={input}
        style={[style, { flex: 1, minHeight: 0, maxHeight: undefined }, getEditorViewStyle(view, base.fontSize ?? 14, base.lineHeight ?? 21)]}
        value={draft}
        onBlur={flush}
        onChangeText={(next) => { undo.current = null; update(next); }}
        onSelectionChange={(event) => {
          const next = event.nativeEvent.selection;
          if (selection && (selection.start !== next.start || selection.end !== next.end)) return;
          caret.current = next;
          if (selection) setSelection(undefined);
        }}
        selection={selection}
        onTouchStart={Platform.OS === 'ios' && selection ? () => setSelection(undefined) : undefined}
        multiline
        scrollEnabled
      />
    </View>
  );
});
