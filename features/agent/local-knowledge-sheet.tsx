import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getActiveToken, getSession } from '@/lib/auth';
import { localKnowledgeStore } from './local-knowledge-store';
import { ArchiveExportPicker } from './archive-export-picker';
import { suggestedArchiveFilename, type ArchiveExportDraft } from './archive-export';
import { createLocalKnowledgeRuntime, type LocalKnowledgeItem, type LocalKnowledgeKind, type LocalKnowledgeMutation,
  type LocalKnowledgeChatExcerpt, type LocalKnowledgePlan, type LocalKnowledgeScope } from './local-knowledge-runtime';

type Colors = { text: string; textSecondary: string; background: string; tint: string; onTint: string };
const categories: Record<LocalKnowledgeKind, string> = { note: 'Daily Notes', document: 'Documents', project: 'Projects', chat: 'Chats' };
type Editor = { kind: 'note' | 'document' | 'project'; id?: string; title: string; text: string };

export function LocalKnowledgeSheet({ request, colors, onClose, onChanged, onUseInChat, onReviewDailyNotes, reviewDailyNotesContent }: {
  request: LocalKnowledgeScope; colors: Colors; onClose: () => void; onChanged?: () => void;
  /** Inserts only into the current cloud composer. It must never send or enqueue. */
  onUseInChat?: (draft: string) => boolean;
  onReviewDailyNotes?: () => void;
  reviewDailyNotesContent?: ReactNode;
}) {
  const safe = useSafeAreaInsets();
  const [allowed, setAllowed] = useState(false);
  const [kind, setKind] = useState<LocalKnowledgeKind>(request.initialKind ?? 'note');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ matches: LocalKnowledgeItem[]; total: number }>({ matches: [], total: 0 });
  const [opened, setOpened] = useState<LocalKnowledgeItem | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [plan, setPlan] = useState<LocalKnowledgePlan | null>(null);
  const [chatExcerpt, setChatExcerpt] = useState<LocalKnowledgeChatExcerpt | null>(null);
  const [exportDraft,setExportDraft] = useState<ArchiveExportDraft|null>(null);
  const [targets, setTargets] = useState<LocalKnowledgeItem[] | null>(null);
  const [projectChats, setProjectChats] = useState<LocalKnowledgeItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const alive = useRef(true);
  const activeRequest = useRef(request);
  activeRequest.current = request;
  const activeDraftCallback = useRef(onUseInChat);
  activeDraftCallback.current = onUseInChat;
  const working = useRef(false);
  const requestRef = useRef(0);
  const isCurrent=async()=>{
    const session=await getSession();
    return alive.current && activeRequest.current === request && AppState.currentState === 'active' && getActiveToken(session) === request.token;
  };
  const runtime = useMemo(() => createLocalKnowledgeRuntime(localKnowledgeStore, request, async () => {
    const session = await getSession();
    return alive.current && activeRequest.current === request && AppState.currentState === 'active' && getActiveToken(session) === request.token;
  }), [request]);
  useEffect(() => {
    alive.current = true;
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') { alive.current = false; runtime.discard(); onClose(); }
    });
    return () => { alive.current = false; runtime.discard(); listener.remove(); };
  }, [onClose, runtime]);

  async function load(nextKind: LocalKnowledgeKind, nextQuery = '') {
    const ticket = ++requestRef.current;
    try {
      const result = await runtime.list(nextKind, nextQuery);
      if (alive.current && ticket === requestRef.current) setFound(result);
    } catch { if (alive.current && ticket === requestRef.current) setStatus('Could not read saved items on this device.'); }
  }
  const start = () => { setAllowed(true); void load(kind); };
  const chooseKind = (next: LocalKnowledgeKind) => {
    runtime.discard(); setPlan(null); setChatExcerpt(null); setExportDraft(null); setEditor(null); setOpened(null); setTargets(null); setProjectChats(null);
    setFound({ matches: [], total: 0 }); setKind(next); setQuery(''); setStatus(''); void load(next);
  };
  async function open(item: LocalKnowledgeItem) {
    const ticket = ++requestRef.current;
    try {
      const fresh = await runtime.open(item.kind, item.id);
      if (alive.current && ticket === requestRef.current) { setOpened(fresh); setProjectChats(null); setStatus(''); }
    } catch { if (alive.current && ticket === requestRef.current) setStatus('That item is no longer available.'); }
  }
  async function preview(change: LocalKnowledgeMutation) {
    if (working.current) return;
    working.current = true; setBusy(true); setStatus('');
    try {
      const result = await runtime.preview(change);
      if (alive.current) setPlan(result);
    } catch (error) {
      if (alive.current) setStatus(error instanceof Error ? error.message : 'Could not prepare a safe preview.');
    } finally { working.current = false; if (alive.current) setBusy(false); }
  }
  async function apply() {
    if (!plan || working.current) return;
    working.current = true; setBusy(true); setStatus('');
    try {
      const outcome = await runtime.confirm(plan);
      if (!alive.current) return;
      setPlan(null); setEditor(null); setOpened(null); setTargets(null); setProjectChats(null);
      setStatus(outcome === 'verified' ? 'Saved and verified on this device.'
        : outcome === 'conflict' ? 'Nothing was confirmed. Refresh and review the current item before trying again.'
          : 'The save could not be verified. Refresh and check the item before trying again.');
      if (outcome === 'verified') onChanged?.();
      void load(kind, query);
    } catch { if (alive.current) { setPlan(null); setStatus('That preview expired or the session changed. Nothing was confirmed.'); } }
    finally { working.current = false; if (alive.current) setBusy(false); }
  }
  async function reviewChatExcerpt(item: LocalKnowledgeItem) {
    if (!onUseInChat || working.current) return;
    working.current = true; setBusy(true); setStatus('');
    try {
      const reviewed = await runtime.prepareChatExcerpt(item);
      if (alive.current) setChatExcerpt(reviewed);
    } catch (error) {
      if (alive.current) setStatus(error instanceof Error ? error.message : 'Could not prepare the excerpt.');
    } finally { working.current = false; if (alive.current) setBusy(false); }
  }
  async function addChatExcerpt() {
    if (!chatExcerpt || !onUseInChat || working.current) return;
    working.current = true; setBusy(true); setStatus('');
    try {
      const draft = await runtime.takeChatExcerpt(chatExcerpt);
      if (!alive.current) return;
      setChatExcerpt(null);
      if (activeRequest.current === request && activeDraftCallback.current?.(draft)) onClose();
      else setStatus('Nothing was added. Open a Cloud chat with an empty composer and try again.');
    } catch (error) {
      if (alive.current) { setChatExcerpt(null); setStatus(error instanceof Error ? error.message : 'No excerpt was added.'); }
    } finally { working.current = false; if (alive.current) setBusy(false); }
  }
  async function prepareExport(selected: LocalKnowledgeItem) {
    if (working.current || selected.readOnlyReason) return;
    working.current=true;setBusy(true);setStatus('');
    try {
      const read=async()=>{
        if(selected.kind==='project') return runtime.projectExportIndex(selected.id);
        const item=await runtime.open(selected.kind,selected.id);
        return {item,markdown:item.text??''};
      };
      const {item,markdown}=await read();
      if(item.version!==selected.version||item.title!==selected.title||item.text!==selected.text||!markdown.trim())
        throw Error('This item changed. Reopen it to review the latest version.');
      if(!await isCurrent())return;
      const filename=item.kind==='note'?item.id+'.md':suggestedArchiveFilename(item.title+(item.kind==='project'?'-index':''));
      setExportDraft({title:item.kind==='project'?item.title+' (chat title index only)':item.title,filename,markdown,
        verifySource:async()=>{
          const fresh=await read();
          return fresh.item.version===item.version && fresh.item.title===item.title && fresh.markdown===markdown;
        }});
    } catch(error){if(alive.current)setStatus(error instanceof Error?error.message:'Could not prepare this export.');}
    finally{working.current=false;if(alive.current)setBusy(false);}
  }
  const back = () => {
    requestRef.current++;
    if (exportDraft) setExportDraft(null);
    else if (chatExcerpt) { runtime.discard(); setChatExcerpt(null); }
    else if (plan) { runtime.discard(); setPlan(null); }
    else if (editor) setEditor(null);
    else if (targets) setTargets(null);
    else if (projectChats) setProjectChats(null);
    else { setOpened(null); void load(kind, query); }
    setStatus('');
  };
  const plain = (text: string) => <Text selectable style={[styles.plain, { color: colors.text }]}>{text}</Text>;
  const button = (label: string, onPress: () => void, disabled = busy) => (
    <Pressable key={label} accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={styles.button}>
      <Text style={{ color: disabled ? colors.textSecondary : colors.tint, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
  const field = (label: string, value: string, onChange: (value: string) => void, large = false) => (
    <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={colors.textSecondary} value={value}
      onChangeText={onChange} multiline={large} maxLength={large ? 24_000 : 120} style={[styles.field, large && styles.multiline, { color: colors.text, borderColor: colors.textSecondary }]} />
  );
  const previewSummary = plan ? plan.change.operation === 'organize'
    ? 'Move “' + plan.before?.title + '” to ' + (plan.destination ? '“' + plan.destination.title + '”' : 'No project') + '. This keeps the whole chat.'
    : plan.change.operation === 'create' ? 'Create “' + plan.change.title + '” on this device.'
      : 'Update “' + plan.before?.title + '”' + (plan.change.title ? ' to “' + plan.change.title + '”' : '') + ' on this device.'
    : '';

  return (
    <Modal presentationStyle="pageSheet" animationType="slide" onRequestClose={onClose}>
      {reviewDailyNotesContent ?? <View accessibilityViewIsModal style={[styles.sheet, { paddingTop: Math.max(18, safe.top), backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>Manage Items on This Device</Text>
          {button('Close', onClose, false)}
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: Math.max(24, safe.bottom), gap: 10 }} keyboardShouldPersistTaps="handled">
          {exportDraft ? <ArchiveExportPicker token={request.token} draft={exportDraft} colors={colors} isCurrent={isCurrent} onBack={()=>setExportDraft(null)} />
            : !allowed ? <>
            {plain('Review knowledge stored on this device. Opening an item does not send it to the AI model, another device, or an archive.')}
            {button('Review items on this device', start)}
            {onReviewDailyNotes && button('Review Daily Notes',onReviewDailyNotes)}
          </> : <>
            {!!(opened || editor || plan || targets || projectChats || chatExcerpt) && button('Back', back)}
            {chatExcerpt ? <>
              {plain('Review the exact text that will be added to this chat draft:')}
              {chatExcerpt.truncated && plain('This is the beginning of the item. The rest will not be added.')}
              {plain(chatExcerpt.draft)}
              {plain('Nothing is sent now. If you press Send later, this text goes through Expert AI Gateway to OpenRouter, becomes part of this chat, and may be included in later messages as context.')}
              {button('Add reviewed text to draft', () => { void addChatExcerpt(); }, busy || !onUseInChat)}
            </> : !!plan ? <>
              {plain(previewSummary)}
              {plan.change.operation !== 'organize' && !!plan.change.text && plain(plan.change.text)}
              {plain('Nothing has changed yet. Review the exact change above.')}
              {button(busy ? 'Verifying…' : 'Confirm this change', () => { void apply(); })}
            </> : editor ? <>
              {editor.kind !== 'note' && field('Title', editor.title, title => setEditor({ ...editor, title }))}
              {editor.kind !== 'project' && field('Exact Markdown', editor.text, text => setEditor({ ...editor, text }), true)}
              {button('Preview change', () => {
                if (editor.id) void preview({ operation: 'edit', kind: editor.kind, id: editor.id, title: editor.kind !== 'note' ? editor.title.trim() : undefined, text: editor.text });
                else if (editor.kind !== 'note') void preview({ operation: 'create', kind: editor.kind, title: editor.title.trim(), text: editor.text });
              })}
            </> : opened ? <>
              {plain(opened.title)}
              {opened.kind === 'chat' && plain('Read-only preview of the last 20 messages, up to 1,500 characters each.')}
              {opened.text !== undefined && plain(opened.text.slice(0, 30_000))}
              {!!opened.text && opened.text.length > 24_000 && opened.kind !== 'chat' && plain('This is a preview. Use the existing editor for longer files.')}
              {opened.readOnlyReason && plain(opened.readOnlyReason)}
              {!opened.readOnlyReason && (opened.kind==='project'||!!opened.text?.trim()) && button(opened.kind==='project'?'Save project chat index to Archive':'Save to Archive',()=>{void prepareExport(opened);})}
              {onUseInChat && !!opened.text?.trim() && !opened.readOnlyReason && opened.kind !== 'project' && button('Review text for this chat', () => { void reviewChatExcerpt(opened); })}
              {opened.kind === 'project' && !projectChats && button('Show chats in this project', () => {
                const ticket = ++requestRef.current;
                void runtime.listProjectChats(opened.id).then(result => { if (alive.current && ticket === requestRef.current) setProjectChats(result.matches); })
                  .catch(() => { if (alive.current && ticket === requestRef.current) setStatus('Could not list the project’s chats.'); });
              })}
              {projectChats?.length === 0 && plain('No chats in this project.')}
              {projectChats?.map(chat => button(chat.title, () => { void open(chat); }))}
              {!opened.readOnlyReason && (opened.text?.length ?? 0) <= 24_000 && opened.kind !== 'chat' && button(opened.kind === 'project' ? 'Rename project' : 'Edit',
                () => setEditor({ kind: opened.kind as Editor['kind'], id: opened.id, title: opened.title, text: opened.text ?? '' }))}
              {opened.kind === 'chat' && opened.id !== request.protectedConversationId && !targets && button('Move to another project', () => {
                void runtime.list('project').then(result => { if (alive.current) setTargets(result.matches); })
                  .catch(() => { if (alive.current) setStatus('Could not list projects.'); });
              })}
              {targets?.filter(target => target.id !== opened.projectId).map(target => button('Move to ' + target.title,
                () => { void preview({ operation: 'organize', kind: 'chat', id: opened.id, projectId: target.id }); }))}
              {!!targets && opened.projectId && button('Remove from project, keep chat',
                () => { void preview({ operation: 'organize', kind: 'chat', id: opened.id, projectId: null }); })}
            </> : <>
              <View style={styles.categories}>
                {(Object.keys(categories) as LocalKnowledgeKind[]).map(key => <Pressable key={key} accessibilityRole="tab"
                  accessibilityState={{ selected: kind === key }} style={styles.button} onPress={() => chooseKind(key)}>
                  <Text style={{ color: kind === key ? colors.tint : colors.textSecondary }}>{categories[key]}</Text>
                </Pressable>)}
              </View>
              {field('Find a saved item', query, value => { setQuery(value); void load(kind, value); })}
              {kind==='note' && onReviewDailyNotes && button('Review Daily Notes',onReviewDailyNotes)}
              {(kind === 'project' || (kind === 'document' && request.conversationId)) && button(kind === 'project' ? 'New project' : 'New Markdown document',
                () => setEditor({ kind: kind as 'project' | 'document', title: '', text: '' }))}
              {plain(found.total ? 'Showing ' + found.matches.length + ' of ' + found.total : 'No saved items in this view.')}
              {found.matches.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={'Open ' + item.title}
                style={styles.button} onPress={() => { void open(item); }}><Text style={{ color: colors.text }}>{item.title}</Text></Pressable>)}
            </>}
            {plain('Local items stay here unless you explicitly send a reviewed excerpt or confirm saving to a private archive. Permanent deletion is not available here.')}
          </>}
          {!!status && <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary }}>{status}</Text>}
        </ScrollView>
      </View>}
    </Modal>
  );
}
const styles = StyleSheet.create({
  sheet: { flex: 1, paddingHorizontal: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  heading: { fontSize: 22, fontWeight: '700' },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  plain: { lineHeight: 20 },
  field: { minHeight: 44, padding: 10, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth },
  multiline: { minHeight: 132, textAlignVertical: 'top' },
  categories: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
