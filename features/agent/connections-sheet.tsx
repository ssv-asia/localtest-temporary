import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getActiveToken, getSession } from '@/lib/auth';
import { createConnectionHandoff, toolQuery, type ConnectionScope, type FlowStatus, type ReviewedConnection,
  type ReviewedConnectionTool } from './connection-contract';
import { invokeConnectionTool, loadConnections, loadConnectionTools, readConnectionFlow, revokeConnection, startConnection } from './connections-client';

type Colors = { text: string; textSecondary: string; background: string; tint: string };
const statusText: Record<FlowStatus, string> = {
  authorization_pending: 'Authorization isn’t verified yet. Check status after completing it in your browser.',
  connected: 'Connection verified. Return to your chat when you’re ready. Nothing was resent.',
  cancelled: 'Authorization was cancelled. Your chat wasn’t changed.',
  expired: 'Authorization expired. Start a new connection if you still need it.',
  disabled: 'This connection is disabled.',
};
export function ConnectionsSheet({ scope, colors, onClose }: {
  scope: ConnectionScope; colors: Colors; onClose: () => void;
}) {
  const safe = useSafeAreaInsets();
  const [catalog, setCatalog] = useState<ReviewedConnection[]>([]);
  const [tools, setTools] = useState<ReviewedConnectionTool[]>([]);
  const [busy, setBusy] = useState(false);
  const [canRefresh, setCanRefresh] = useState(false);
  const [message, setMessage] = useState('');
  const [tool, setTool] = useState<ReviewedConnectionTool | null>(null);
  const [query, setQuery] = useState('');
  const [approval, setApproval] = useState<{ tool: ReviewedConnectionTool; query: string } | null>(null);
  const [result, setResult] = useState('');
  const alive = useRef(false);
  const working = useRef(false);
  const generation = useRef(0);
  const visibleScope = useRef(scope);
  visibleScope.current = scope;
  const isCurrent = useCallback(async () => {
    const session = await getSession();
    return alive.current && visibleScope.current.turnId === scope.turnId && visibleScope.current.token === scope.token &&
      getActiveToken(session) === scope.token;
  }, [scope.turnId, scope.token]);
  const handoff = useMemo(() => createConnectionHandoff({
    isCurrent, start: async id => {
      const row = (await loadConnections(scope.token)).find(item => item.id === id);
      if (AppState.currentState !== 'active' || !row?.eligible ||
        !['not_connected','cancelled','expired'].includes(row.status) || !await isCurrent()) throw Error('This connection is unavailable.');
      return startConnection(scope.token,id);
    },
    open: async url => {
      if (AppState.currentState !== 'active') throw Error('Return to Connections to continue.');
      return WebBrowser.openBrowserAsync(url);
    },
    status: flowId => readConnectionFlow(scope.token,flowId),
  }), [isCurrent, scope.token]);

  const reload = useCallback(async () => {
    const sequence = ++generation.current;
    try {
      if (!await isCurrent()) return;
      const entries = await loadConnections(scope.token);
      const availableTools = await loadConnectionTools(scope.token, entries).catch(() => []);
      if (sequence !== generation.current || !await isCurrent()) return;
      setCatalog(entries);
      setTools(availableTools);
      setApproval(null);
      setResult('');
      setTool(current => current && availableTools.some(candidate => candidate.id === current.id &&
        candidate.connectionId === current.connectionId && candidate.minimum === current.minimum &&
        candidate.maximum === current.maximum && candidate.label === current.label) ? current : null);
      if (!entries.some(item => item.eligible)) setMessage('No reviewed connections are available for this account.');
    } catch {
      if (sequence !== generation.current || !await isCurrent()) return;
      setCatalog([]); setTools([]); setTool(null); setApproval(null); setResult('');
      setMessage('Connections aren’t available right now. You can return to your chat.');
    }
  }, [isCurrent, scope.token]);
  const close = () => {
    alive.current = false; generation.current++; handoff.clear(); onClose();
  };
  const applyStatus = useCallback(async (status: FlowStatus | null) => {
    if (!await isCurrent()) return;
    setCanRefresh(handoff.canRefresh());
    if (status) setMessage(statusText[status]);
    if (status && status !== 'authorization_pending') await reload();
  }, [handoff, isCurrent, reload]);
  const check = useCallback(async () => {
    if (working.current || !handoff.canRefresh() || AppState.currentState !== 'active') return;
    working.current = true; setBusy(true);
    try { await applyStatus(await handoff.refresh()); }
    catch { if (await isCurrent()) setMessage('Could not verify authorization. You can check again or return to chat.'); }
    finally { working.current = false; if (await isCurrent()) setBusy(false); }
  }, [applyStatus, handoff, isCurrent]);
  useEffect(() => {
    alive.current = true;
    void reload();
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      if (handoff.canRefresh()) void check();
      else if (!working.current) void reload();
    });
    return () => { generation.current++; alive.current = false; handoff.clear(); listener.remove(); };
  }, [check, handoff, reload]);

  const connect = async (row: ReviewedConnection) => {
    if (working.current || AppState.currentState !== 'active') return;
    working.current = true; setBusy(true); setMessage('');
    try { await applyStatus(await handoff.connect(row)); }
    catch { if (await isCurrent()) { setCanRefresh(handoff.canRefresh()); setMessage('Authorization could not be verified. Nothing was resent or run.'); } }
    finally { working.current = false; if (await isCurrent()) setBusy(false); }
  };
  const run = async () => {
    const selected = approval;
    if (!selected || working.current || AppState.currentState !== 'active') return;
    setApproval(null); setResult(''); setMessage('');
    working.current = true; setBusy(true);
    try {
      const text = await invokeConnectionTool(scope.token, selected.tool, selected.query, async () =>
        AppState.currentState === 'active' && await isCurrent());
      if (await isCurrent()) setResult(text);
    } catch {
      if (await isCurrent()) { setMessage('This request couldn’t be verified. Check the connection before retrying.'); await reload(); }
    } finally { working.current = false; if (await isCurrent()) setBusy(false); }
  };
  const revoke = (row: ReviewedConnection) => {
    Alert.alert('Disconnect ' + row.label + '?', 'This removes access to the connection and its tools.', [
      { text:'Cancel',style:'cancel' }, { text:'Disconnect',style:'destructive',onPress:() => {
        if (working.current || AppState.currentState !== 'active') return;
        working.current = true; setBusy(true); setApproval(null); setResult('');
        void revokeConnection(scope.token,row.id,async () => AppState.currentState === 'active' && await isCurrent()).then(async () => {
          if (!await isCurrent()) return;
          setTools(previous => previous.filter(item => item.connectionId !== row.id));
          setTool(current => current?.connectionId === row.id ? null : current);
          setMessage('Connection disconnected. Its tools are no longer available.');
        }).catch(async () => { if (await isCurrent()) setMessage('Could not verify the disconnect. Check the catalog before retrying.'); }).finally(async () => {
          if (await isCurrent()) { await reload(); setBusy(false); }
          working.current = false;
        });
      }},
    ]);
  };

  const button = (label: string, action: () => void, disabled = busy) => (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={action} style={styles.button}>
      <Text style={{ color: disabled ? colors.textSecondary : colors.tint, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
  const visible = catalog.filter(row => row.eligible && row.status !== 'unavailable' && row.status !== 'disabled');
  return (
    <Modal presentationStyle="pageSheet" animationType="slide" onRequestClose={close}>
      <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.background, paddingTop: Math.max(18,safe.top) }]}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={{ color:colors.text,fontSize:22,fontWeight:'700' }}>Connections</Text>
          {button('Return to chat', close, false)}
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom:Math.max(safe.bottom,24),gap:12 }} keyboardShouldPersistTaps="handled">
          <Text style={{ color:colors.textSecondary }}>Review connections here. Authorize in your browser. Don’t enter passwords or keys in Expert AI chat.</Text>
          {visible.map(row => <View key={row.id} style={styles.row}>
            <Text style={{ color:colors.text }}>{row.label}</Text>
            {row.status === 'connected'
              ? button('Disconnect ' + row.label, () => revoke(row))
              : ['not_connected','cancelled','expired'].includes(row.status)
                ? button('Connect ' + row.label, () => { void connect(row); }, busy || canRefresh)
                : <Text style={{ color:colors.textSecondary }}>Authorization pending</Text>}
          </View>)}
          {canRefresh && button('Check authorization status', () => { void check(); })}
          {tools.length > 0 && <Text accessibilityRole="header" style={{ color:colors.text,fontWeight:'600' }}>Read-only tools</Text>}
          {tools.map(item => <View key={item.id}>{button(item.label, () => { setTool(item); setQuery(''); setApproval(null); setResult(''); })}</View>)}
          {tool && !approval && <>
            <Text style={{ color:colors.textSecondary }}>Only the search text below will go to this reviewed tool. Your chat, files, and drafts won’t be shared.</Text>
            <TextInput accessibilityLabel="Tool search query" placeholder="Enter search text" placeholderTextColor={colors.textSecondary}
              value={query} maxLength={tool.maximum} editable={!busy} onChangeText={setQuery} style={[styles.input,{ color:colors.text,borderColor:colors.textSecondary }]} />
            {button('Review search', () => {
              const value = toolQuery(tool,query);
              if (value) setApproval({tool,query:value});
            }, busy || !toolQuery(tool,query))}
          </>}
          {approval && <>
            <Text style={{ color:colors.text }}>Run {approval.tool.label} with this exact text?</Text>
            <Text selectable style={{ color:colors.text }}>{approval.query}</Text>
            {button('Run this read-only search', () => { void run(); })}
            {button('Cancel search', () => setApproval(null))}
          </>}
          {!!result && <Text selectable style={{ color:colors.text }}>{result}</Text>}
          {!!message && <Text accessibilityLiveRegion="polite" style={{ color:colors.textSecondary }}>{message}</Text>}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet:{flex:1,paddingHorizontal:18},
  header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:12},
  row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10},
  button:{minHeight:44,justifyContent:'center',paddingHorizontal:4},
  input:{padding:10,borderRadius:8,borderWidth:StyleSheet.hairlineWidth,minHeight:44},
});
