import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { prepareDailyNoteBackup } from './prepare-daily-note-backup';
import { DailyNoteArchiveBackup } from './archive-backup-screen';
import type { DailyBackupDraft } from './archive-backup';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts } from '@/constants/theme';
import * as Clipboard from 'expo-clipboard';
import { EditorToolbar, getEditorViewStyle } from '@/features/writing/editor-toolbar';
import { applyEditorClipboardAction, defaultEditorView, expandEditorSelection, normalizeEditorSelection, type SelectionAction, toggleInline, toggleLinePrefix, type EditorSelection, type InlineFormat } from '@/features/writing/editor-format';
import {
  NoteMarkdown,
  autoContinueList,
  notePaletteFrom,
  wordCount,
} from '@/features/daily-notes/note-markdown';

interface ThemeColors {
  text: string;
  textSecondary: string;
  textTertiary: string;
  background: string;
  sheetBackground: string;
  border: string;
  surface: string;
  surfaceRaised: string;
  accent: string;
  errorColor: string;
  successColor: string;
}

export interface NoteWriterAction {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}

interface NoteWriterProps {
  visible: boolean;
  colors: ThemeColors;
  isDark: boolean;
  title: string;
  streak: number;
  isViewingToday: boolean;
  /** Identifies the note in the editor; a change re-seeds the draft. */
  noteId: string | null;
  body: string;
  /** Debounced-persisted by the parent (mapped to the note id). */
  onChangeBody: (next: string) => void | Promise<void>;
  onClose: () => void;
  onBackToToday: () => void;
  /** Extra actions surfaced in the overflow menu (AI insights, share, etc.). */
  actions: NoteWriterAction[];
}

export function NoteWriter({
  visible,
  colors,
  isDark,
  title,
  streak,
  isViewingToday,
  noteId,
  body,
  onChangeBody,
  onClose,
  onBackToToday,
  actions,
}: NoteWriterProps) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(body);
  const [view, setView] = useState(defaultEditorView);
  const undo = useRef<{ text: string; selection: EditorSelection; after: string } | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [mode, setMode] = useState<'write' | 'read'>('write');
  // `selection` always tracks the caret (via onSelectionChange). We only *control*
  // the TextInput's selection prop transiently — right after a programmatic caret
  // move — so normal typing stays uncontrolled and never fights the cursor.
  const [selection, setSelection] = useState<{ start: number; end: number }>({ start: 0, end: 0 });
  const selectionRef = useRef(selection);
  const [applySel, setApplySel] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [backupDraft, setBackupDraft] = useState<DailyBackupDraft | null>(null);
  useEffect(() => { setBackupDraft(null); }, [visible, noteId]);
  const [saveState, setSaveState] = useState<'saved' | 'pending' | 'error'>('saved');
  const [words, setWords] = useState(() => wordCount(body));
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [iosKeyboardVisible, setIosKeyboardVisible] = useState(false);
  const inputRef = useRef<TextInput>(null);
  const activeNote = useRef({ visible, noteId, mode });
  activeNote.current = { visible, noteId, mode };
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveRevisionRef = useRef(0);
  const lastId = useRef<string | null>(null);

  const palette = useMemo(() => notePaletteFrom(colors), [colors]);

  // Re-seed the draft when the writer opens or the underlying note swaps (e.g.
  // the "Today" button, or opening an archived note straight into the writer).
  useEffect(() => {
    if (!visible) {
      lastId.current = null;
      return;
    }
    if (noteId !== lastId.current) {
      lastId.current = noteId;
      setDraft(body);
      undo.current = null;
      selectionRef.current = { start: 0, end: 0 };
      setApplySel(false);
      setMode('write');
      setMenuOpen(false);
      setSaveState('saved');
    }
  }, [visible, noteId, body]);

  // Preserve Android's manual inset path. On iOS the safe-area spacer is useful
  // while the keyboard is hidden, but must be removed while KeyboardAvoidingView
  // is moving the formatting bar above the keyboard.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (Platform.OS === 'ios') {
      const show = Keyboard.addListener('keyboardWillShow', () => setIosKeyboardVisible(true));
      const hide = Keyboard.addListener('keyboardWillHide', () => setIosKeyboardVisible(false));
      return () => { show.remove(); hide.remove(); };
    }
    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      setKeyboardHeight(event.endCoordinates.height);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);

  // Counting the whole note on every keystroke makes long journals feel
  // sticky while the native editor is scrolling. Update the small counter
  // after typing settles instead.
  useEffect(() => {
    const timer = setTimeout(() => setWords(wordCount(draft)), 250);
    return () => clearTimeout(timer);
  }, [draft]);

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!applySel) return;
    const timer = setTimeout(() => setApplySel(false), 180);
    return () => clearTimeout(timer);
  }, [applySel, selection]);

  const scheduleSave = (next: string) => {
    if (Platform.OS !== 'ios') {
      setSaveState('pending');
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        onChangeBody(next);
        setSaveState('saved');
        debounceRef.current = null;
      }, 500);
      return;
    }
    const revision = ++saveRevisionRef.current;
    setSaveState('pending');
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      Promise.resolve().then(() => onChangeBody(next)).then(
        () => { if (revision === saveRevisionRef.current) setSaveState('saved'); },
        () => { if (revision === saveRevisionRef.current) setSaveState('error'); },
      );
    }, 500);
  };
  const persistNow = async (next: string): Promise<boolean> => {
    if (Platform.OS !== 'ios') {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      onChangeBody(next);
      setSaveState('saved');
      return true;
    }
    const revision = ++saveRevisionRef.current;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setSaveState('pending');
    try {
      await onChangeBody(next);
      if (revision === saveRevisionRef.current) setSaveState('saved');
      return true;
    } catch {
      if (revision === saveRevisionRef.current) setSaveState('error');
      return false;
    }
  };

  const handleChange = (next: string) => {
    undo.current = null;
    const cont = autoContinueList(draftRef.current, next);
    draftRef.current = cont?.text ?? next;
    if (cont) {
      setDraft(cont.text);
      const nextSelection = { start: cont.caret, end: cont.caret };
      selectionRef.current = nextSelection;
      setSelection(nextSelection);
      setApplySel(true);
      scheduleSave(cont.text);
    } else {
      setDraft(next);
      scheduleSave(next);
    }
  };

  const setFormatted = (text: string, nextSelection: EditorSelection) => {
    draftRef.current = text;
    setDraft(text);
    selectionRef.current = nextSelection;
    setSelection(nextSelection);
    setApplySel(true);
    scheduleSave(text);
    inputRef.current?.focus();
  };
  const applyPrefix = (kind: 'task' | 'heading' | 'bullet' | 'number' | 'quote') => {
    const text = draftRef.current;
    const before = selectionRef.current;
    const res = toggleLinePrefix(text, before.start, kind);
    undo.current = { text, selection: before, after: res.text };
    setFormatted(res.text, { start: res.caret, end: res.caret });
  };
  const applyInline = (kind: InlineFormat) => {
    const text = draftRef.current;
    const before = selectionRef.current;
    const res = toggleInline(text, before, kind);
    undo.current = { text, selection: before, after: res.text };
    setFormatted(res.text, res.selection);
  };
  const undoFormat = () => {
    const previous = undo.current;
    if (!previous || previous.after !== draftRef.current) return;
    undo.current = null;
    setFormatted(previous.text, previous.selection);
  };

  const selectText = (next: EditorSelection) => {
    selectionRef.current = next;
    setSelection(next);
    setApplySel(true);
    inputRef.current?.focus();
  };
  const useClipboard = async (action: SelectionAction) => {
    const original = draftRef.current;
    const result = await applyEditorClipboardAction(action, original, selectionRef.current, {
      writeClipboard: Clipboard.setStringAsync,
      isCurrent: (text, span) => {
        const current = normalizeEditorSelection(draftRef.current, selectionRef.current);
        return activeNote.current.visible && activeNote.current.noteId === noteId && activeNote.current.mode === 'write'
          && draftRef.current === text && current.start === span.start && current.end === span.end;
      },
      applyCut: (next, span) => {
        undo.current = { text: original, selection: span, after: next };
        setFormatted(next, { start: span.start, end: span.start });
      },
    });
    if (!activeNote.current.visible || activeNote.current.noteId !== noteId) return;
    if (result === 'empty') Alert.alert('Select text first', 'Tap Line or Paragraph, or select text in the editor.');
    if (result === 'failed') Alert.alert('Could not copy text', 'Your note was not changed.');
    if (result === 'changed') Alert.alert('Copied, not cut', 'The note or selection changed before cut finished.');
  };
  const close = async () => {
    if (Platform.OS !== 'ios') {
      persistNow(draftRef.current);
      Keyboard.dismiss();
      onClose();
      return;
    }
    if (!(await persistNow(draftRef.current))) return;
    activeNote.current.visible = false;
    Keyboard.dismiss();
    onClose();
  };

  // The iOS toolbar should touch the keyboard while it is visible; retain the
  // bottom safe area only when the editor is not using the keyboard.
  const bottomPad = Platform.OS === 'ios'
    ? iosKeyboardVisible ? 0 : Math.max(insets.bottom, 8)
    : keyboardHeight > 0 ? keyboardHeight : Math.max(insets.bottom, 8);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => { if (backupDraft) setBackupDraft(null); else void close(); }}>
      <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        {backupDraft ? <DailyNoteArchiveBackup draft={backupDraft} colors={colors} onClose={() => setBackupDraft(null)} /> : <>
        {/* Top bar */}
        <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
          <Pressable onPress={close} hitSlop={8} style={styles.topIcon}>
            <Ionicons name="chevron-back" size={26} color={colors.text} />
          </Pressable>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
              {title}
            </Text>
            <Text style={[styles.sub, { color: colors.textTertiary }]}> 
              {words} {words === 1 ? 'word' : 'words'}
              {streak > 0 ? `  ·  🔥 ${streak}` : ''}
              {mode === 'write' ? '  ·  ' : ''}
              {mode === 'write' ? (
                <Text
                  accessibilityRole={saveState === 'error' ? 'button' : undefined}
                  accessibilityLabel={saveState === 'error' ? 'Note could not be saved. Tap to retry.' : undefined}
                  onPress={saveState === 'error' ? () => void persistNow(draftRef.current) : undefined}
                  style={saveState === 'error' ? { color: colors.errorColor, textDecorationLine: 'underline' } : undefined}
                >
                  {saveState === 'pending' ? 'Saving…' : saveState === 'error' ? 'Could not save · Tap to retry' : 'Saved'}
                </Text>
              ) : null}
            </Text>
          </View>
          {!isViewingToday ? (
            <Pressable
              onPress={() => {
                if (Platform.OS === 'ios') {
                  void persistNow(draftRef.current).then((saved) => { if (saved) onBackToToday(); });
                } else {
                  persistNow(draftRef.current);
                  onBackToToday();
                }
              }}
              hitSlop={8}
              style={styles.topIcon}
            >
              <Ionicons name="today-outline" size={22} color={colors.text} />
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => {
              if (mode === 'write') {
                if (Platform.OS === 'ios') {
                  void persistNow(draftRef.current).then((saved) => {
                    if (!saved) return;
                    Keyboard.dismiss();
                    setMode('read');
                  });
                } else {
                  persistNow(draftRef.current);
                  Keyboard.dismiss();
                  setMode('read');
                }
              } else {
                setMode('write');
                setTimeout(() => inputRef.current?.focus(), 60);
              }
            }}
            hitSlop={8}
            style={styles.topIcon}
          >
            <Ionicons name={mode === 'write' ? 'eye-outline' : 'create-outline'} size={22} color={colors.text} />
          </Pressable>
          <Pressable onPress={() => setMenuOpen((v) => !v)} hitSlop={8} style={styles.topIcon}>
            <Ionicons name="ellipsis-horizontal" size={22} color={colors.text} />
          </Pressable>
        </View>

        {/* Overflow menu */}
        {menuOpen ? (
          <View style={[styles.menu, { backgroundColor: colors.surfaceRaised, borderColor: colors.border }]}>
            {Platform.OS === 'ios' && isViewingToday && noteId ? (
              <Pressable accessibilityRole="button" onPress={() => {
                const markdown = draftRef.current;
                const backup = prepareDailyNoteBackup(noteId, markdown);
                if (!backup) { Alert.alert('Nothing to back up', 'Write something in today\'s note first.'); return; }
                setMenuOpen(false);
                Keyboard.dismiss();
                void persistNow(markdown).then(saved => {
                  if (saved && activeNote.current.visible && activeNote.current.noteId === noteId && draftRef.current === markdown) setBackupDraft(backup);
                });
              }} style={({ pressed }) => [styles.menuItem, { opacity: pressed ? 0.6 : 1 }]}>
                <Ionicons name="archive-outline" size={18} color={colors.text} />
                <Text style={[styles.menuLabel, { color: colors.text }]}>Back up to private archive</Text>
              </Pressable>
            ) : null}
            {actions.map((a) => (
              <Pressable
                key={a.label}
                onPress={() => {
                  setMenuOpen(false);
                  persistNow(draftRef.current); // don't lose the last unsaved edits
                  a.onPress();
                }}
                style={({ pressed }) => [styles.menuItem, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Ionicons name={a.icon} size={18} color={colors.text} />
                <Text style={[styles.menuLabel, { color: colors.text }]}>{a.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* Keep writing actions outside the keyboard-adjusted body. */}
        {mode === 'write' ? (
      <EditorToolbar palette={{ background: colors.surfaceRaised, border: colors.border, text: colors.text }} view={view} onView={setView} onInline={applyInline}
        onSelect={(unit) => selectText(expandEditorSelection(draftRef.current, selectionRef.current, unit))}
        onClipboard={(action) => { void useClipboard(action); }}
        onUndo={undo.current?.after === draft ? undoFormat : undefined}
        actions={[
          { label: 'Heading', short: 'H', run: () => applyPrefix('heading') },
          { label: 'Bulleted list', short: 'List', run: () => applyPrefix('bullet') },
        { label: 'Numbered list', short: '1.', run: () => applyPrefix('number') },
          { label: 'Checklist', short: 'Task', run: () => applyPrefix('task') },
          { label: 'Quote', short: 'Quote', run: () => applyPrefix('quote') },
          { label: 'Hide keyboard', short: 'Hide', run: () => Keyboard.dismiss() },
        ]}
      />
        ) : null}

        {/* Body */}
        <KeyboardAvoidingView
          style={{ flex: 1, paddingBottom: bottomPad }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 48 : 0}
        >
          {mode === 'write' ? (
            <>
              <TextInput
                ref={inputRef}
                value={draft}
                onChangeText={handleChange}
                onSelectionChange={(e) => {
                  // Track the caret without re-rendering the full writer on
                  // every selection/scroll event. Selection is only React
                  // state when applying a formatting command.
                  const next = e.nativeEvent.selection;
                  if (applySel && (selection.start !== next.start || selection.end !== next.end)) return;
                  selectionRef.current = next;
                  if (applySel) setApplySel(false);
                }}
                selection={applySel ? selection : undefined}
                onBlur={() => persistNow(draftRef.current)}
                multiline
                autoFocus
                placeholder="Start writing…"
                placeholderTextColor={colors.textTertiary}
                style={[styles.editor, { color: colors.text }, getEditorViewStyle(view, 16.5, 26)]}
                textAlignVertical="top"
                scrollEnabled
                autoCorrect
                keyboardAppearance={isDark ? 'dark' : 'default'}
              />
            </>
          ) : (
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={styles.readPad}
              keyboardShouldPersistTaps="handled"
            >
              {draft.trim() === '' ? (
                <Text style={{ color: colors.textTertiary, fontFamily: Fonts.sans, fontSize: 15.5 }}>
                  Nothing written yet.
                </Text>
              ) : (
                <NoteMarkdown
                  body={draft}
                  palette={palette}
                  fontScale={1.05}
                  onToggleTask={(next) => {
                    setDraft(next);
                    persistNow(next);
                  }}
                />
              )}
            </ScrollView>
          )}
        </KeyboardAvoidingView>
        </>}

      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topIcon: {
    padding: 6,
  },
  title: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 15.5,
  },
  sub: {
    fontFamily: Fonts.sans,
    fontSize: 11.5,
    marginTop: 1,
  },
  menu: {
    position: 'absolute',
    right: 10,
    top: 48,
    zIndex: 20,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
    minWidth: 190,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  menuLabel: {
    fontFamily: Fonts.sansMedium,
    fontSize: 14,
  },
  editor: {
    flex: 1,
    minHeight: 0,
    marginHorizontal: 12,
    marginTop: 10,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 18,
    borderRadius: 16,
    fontFamily: Fonts.sans,
    fontSize: 16.5,
    lineHeight: 26,
  },
  readPad: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 40,
  },
});
