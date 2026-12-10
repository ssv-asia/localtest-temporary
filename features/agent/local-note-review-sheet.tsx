import { useEffect, useRef, useState } from 'react';
import { AppState, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getActiveToken, getSession } from '@/lib/auth';
import { listDailyNotes } from '@/lib/daily-notes';
import { parseLocalNoteReview, reviewLocalNotes, selectedNoteMarkdown, type LocalNoteReview } from './local-note-review';
import { ArchiveExportPicker } from './archive-export-picker';
import type { ArchiveExportDraft } from './archive-export';

type Request = { token: string; threshold: number };
type Colors = { text: string; textSecondary: string; background: string; tint: string; onTint: string };
export function LocalNoteReviewSheet({ request, archive, colors, onClose, embedded=false }: {
  request: Request; archive?: string; colors: Colors; onClose: () => void; embedded?: boolean;
}) {
  const safe = useSafeAreaInsets();
  const [results, setResults] = useState<LocalNoteReview | null>(null);
  const [threshold,setThreshold]=useState(String(request.threshold));
  const [exportDraft,setExportDraft]=useState<ArchiveExportDraft|null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const mounted = useRef(true);
  const working = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') onClose();
    });
    return () => { mounted.current = false; listener.remove(); };
  }, [onClose]);
  const isCurrent = async () => {
    const session = await getSession();
    return mounted.current && AppState.currentState === 'active' && getActiveToken(session) === request.token;
  };
  const words=parseLocalNoteReview('/daily-notes over '+threshold)?.threshold;
  const reveal = async () => {
    if (working.current || results || words==null) return;
    working.current = true;
    setBusy(true);
    setStatus('');
    try {
      if (!await isCurrent()) { if (mounted.current) onClose(); return; }
      // This is the only note read; it requires the explicit foreground Review tap.
      const found = reviewLocalNotes(await listDailyNotes(), words);
      if (!await isCurrent()) { if (mounted.current) onClose(); return; }
      setResults(found);
    } catch {
      if (mounted.current) setStatus('Could not read the notes on this device.');
    } finally { working.current = false; if (mounted.current) setBusy(false); }
  };
  const markdown = results ? selectedNoteMarkdown(results.matches, selected) : null;
  const copy = async () => {
    if (working.current || !preview || !markdown) return;
    working.current = true;
    setBusy(true);
    try {
      if (!await isCurrent()) { if (mounted.current) onClose(); return; }
      const success = await Clipboard.setStringAsync(markdown);
      if (mounted.current) setStatus(success ? 'Markdown copied. Nothing was uploaded.' : 'Could not copy Markdown.');
    } catch {
      if (mounted.current) setStatus('Could not copy Markdown.');
    } finally { working.current = false; if (mounted.current) setBusy(false); }
  };
  const prepareArchive = () => {
    if (!results||!markdown||!preview||working.current) return;
    const notes=results.matches.filter(note=>selected.includes(note.id));
    if(!notes.length)return;
    const filename=notes.length===1 ? notes[0].id+'.md' : 'daily-notes-'+notes[0].id+'-'+notes[notes.length-1].id+'.md';
    setExportDraft({title:notes.length===1?notes[0].title:notes.length+' selected Daily Notes',filename,markdown,
      verifySource:async()=>{
        const fresh=await listDailyNotes();
        return notes.every(note=>fresh.some(current=>current.id===note.id&&current.title===note.title&&current.body===note.body));
      }});
  };
  const action = (label: string, onPress: () => void, disabled = false) =>
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={styles.action}><Text style={{ color: disabled ? colors.textSecondary : colors.tint, fontWeight: '600' }}>{label}</Text></Pressable>;
  const body = (
      <View style={[styles.sheet, { backgroundColor: colors.background, paddingTop: Math.max(safe.top, 18) }]} accessibilityViewIsModal>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Review Daily Notes</Text>
          {action(embedded?'Back to device items':'Close', onClose)}
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: Math.max(safe.bottom, 24), gap: 10 }}>
          {exportDraft ? <ArchiveExportPicker token={request.token} draft={exportDraft} colors={colors} isCurrent={isCurrent} onBack={()=>setExportDraft(null)} /> : <>
          <Text style={{ color: colors.textSecondary }}>
            Choose how many words a note must exceed. Reviewing and selecting notes stays on this device. Nothing is uploaded unless you confirm a private archive save.
          </Text>
          <TextInput value={threshold} onChangeText={value=>{
            setThreshold(value);setResults(null);setSelected([]);setPreview(false);setStatus('');
          }} editable={!busy} maxLength={5} accessibilityLabel="More than how many words?"
            keyboardType="number-pad" style={[styles.threshold, {color:colors.text,borderColor:colors.textSecondary}]} />
          {words==null&&<Text style={{color:colors.textSecondary}}>Enter a word count from 0 to 10,000.</Text>}
          {!results && action(busy ? 'Checking notes…' : 'Review notes on this device', () => { void reveal(); }, busy||words==null)}
          {!!results && <>
            <Text style={{ color: colors.text }}>{results.total
              ? results.matches.length === results.total ? results.total + ' matching notes' : 'Showing ' + results.matches.length + ' of ' + results.total + ' matches'
              : 'No matching notes found.'}</Text>
            {results.partial && <Text style={{ color: colors.textSecondary }}>Large notes were skipped to keep the review responsive.</Text>}
            {results.matches.map(note => (
              <Pressable key={note.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected.includes(note.id) }}
                accessibilityLabel={note.id + ', ' + note.words + ' words'}
                onPress={() => { setSelected(values => values.includes(note.id) ? values.filter(id => id !== note.id) : [...values, note.id]); setPreview(false); setStatus(''); }}
                style={styles.row}>
                <Text style={{ color: selected.includes(note.id) ? colors.tint : colors.text }}>{(selected.includes(note.id) ? '✓  ' : '○  ') + note.id}</Text>
                <Text style={{ color: colors.textSecondary }}>{note.words} words</Text>
              </Pressable>
            ))}
            {!!selected.length && !markdown && <Text style={{ color: colors.textSecondary }}>The selection is too large to copy together. Select fewer notes.</Text>}
            {!!markdown && !preview && action('Preview selected Markdown', () => setPreview(true))}
            {preview && !!markdown && <>
              <Text selectable style={[styles.preview, { color: colors.text }]}>{markdown}</Text>
              <Text style={{ color: colors.textSecondary }}>{archive
                ? 'Copy the Markdown and paste it into a file in ' + archive + '.'
                : 'Copy the Markdown, then choose an archive and paste it into its editor.'}</Text>
              {action(busy ? 'Copying…' : 'Copy Markdown', () => { void copy(); }, busy)}
              {action('Save to Archive', prepareArchive, busy)}
            </>}
          </>}
          {!!status && <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary }}>{status}</Text>}
          </>}
        </ScrollView>
      </View>
  );
  return embedded ? body : <Modal presentationStyle="pageSheet" animationType="slide" onRequestClose={onClose}>{body}</Modal>;
}
const styles = StyleSheet.create({
  sheet: { flex: 1, paddingHorizontal: 20 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 22, fontWeight: '700' },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  preview: { fontFamily: 'Menlo', fontSize: 12, lineHeight: 18 },
  threshold:{minHeight:44,borderWidth:StyleSheet.hairlineWidth,borderRadius:8,paddingHorizontal:8},
});
