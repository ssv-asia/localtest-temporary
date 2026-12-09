import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getSession, isIosAiScopedToken } from '@/lib/auth';
import { GATEWAY_BASE_URL } from '@/lib/gateway-client';
import { Colors } from '@/constants/theme';
import { decodeVaultCards, vaultError, type VaultCard, type VaultLookup } from './vault-lookup-contract';

type Results = { token: string; scope?: string; kind: VaultLookup['vault']; busy?: boolean; cards?: VaultCard[]; error?: string };

export function useIosVaultLookup(token: string | undefined, scope: string | undefined) {
  const [state, setState] = useState<Results | null>(null);
  const pending = useRef<AbortController | null>(null);
  const latest = useRef({ token, scope });
  latest.current = { token, scope };
  const close = useCallback(() => { pending.current?.abort(); pending.current = null; setState(null); }, []);
  useEffect(() => { close(); return () => pending.current?.abort(); }, [token, scope, close]);

  const lookup = useCallback(async (intent: VaultLookup) => {
    if (pending.current) return;
    Keyboard.dismiss();
    const issued = token ?? '';
    const resultBase = { token: issued, scope, kind: intent.vault };
    if (!issued || !isIosAiScopedToken(issued)) {
      setState({...resultBase,error:'Sign in with your current iOS session to search the vault.'});
      return;
    }
    if (intent.query.length < 3 || intent.query.length > 500 || /[\r\n]/.test(intent.query)) {
      setState({...resultBase,error:'Enter a single-line search of 3 to 500 characters after /' + intent.vault + '.'});
      return;
    }
    const op = new AbortController();
    const timer = setTimeout(() => op.abort(), 12000);
    pending.current = op;
    setState({...resultBase,busy:true});
    const current = () => pending.current === op && latest.current.token === issued && latest.current.scope === scope;
    try {
      if ((await getSession())?.token !== issued || !current()) return;
      const response = await fetch(GATEWAY_BASE_URL + '/v1/vault/search', {
        method:'POST', redirect:'error', signal:op.signal,
        headers:{Authorization:'Bearer ' + issued,'Content-Type':'application/json','Cache-Control':'no-store'},
        body:JSON.stringify(intent),
      });
      const json = await response.json().catch(() => null);
      if (!current() || (await getSession())?.token !== issued || !current()) return;
      if (!response.ok) {
        const code = typeof json?.error === 'string' ? json.error : json?.error?.code ?? json?.code;
        setState({...resultBase,error:vaultError(response.status===401 ? 'unauthorized' : code)});
        return;
      }
      setState({...resultBase,cards:decodeVaultCards(json,intent.vault)});
    } catch {
      if (current()) setState({...resultBase,error:vaultError(null)});
    } finally {
      clearTimeout(timer);
      if (pending.current === op) pending.current = null;
    }
  }, [token, scope]);
  return {lookup,close,state:state?.token === (token ?? '') && state.scope === scope ? state : null};
}

export function IosVaultLookupSheet({ state, close, isDark }: { state: Results | null; close: () => void; isDark: boolean }) {
  const c = Colors[isDark?'dark':'light'];
  return <Modal visible={!!state} transparent animationType="fade" onRequestClose={close}>
    <View style={styles.backdrop}>
      <View accessibilityViewIsModal style={[styles.card,{backgroundColor:c.background}]}>
        <Text accessibilityRole="header" style={[styles.title,{color:c.text}]}>{state?.kind === 'ssv' ? 'Private ssv vault' : 'AEC vault'}</Text>
        <Text style={{color:c.textSecondary}}>Source excerpts only. This search doesn’t send your query or excerpts to OpenRouter.</Text>
        {state?.busy ? <ActivityIndicator accessibilityLabel="Searching vault" color={c.tint} /> : null}
        {state?.error ? <Text accessibilityRole="alert" style={{color:c.text}}>{state.error}</Text> : null}
        {state?.cards ? <ScrollView style={{flexShrink:1}}>
          {state.cards.length === 0 ? <Text style={{color:c.text}}>No matching sources. Try a different term.</Text> : state.cards.map((card,index)=><View key={index} style={[styles.excerpt,{borderColor:c.border}]}>
            <Text accessibilityRole="header" style={{color:c.text,fontWeight:'600'}}>{card.source}</Text>
            <Text selectable style={{color:c.text,lineHeight:21}}>{card.excerpt}</Text>
          </View>)}
        </ScrollView> : null}
        <Pressable onPress={close} accessibilityRole="button" style={styles.close}><Text style={{color:c.tint,fontWeight:'600'}}>Close</Text></Pressable>
      </View>
    </View>
  </Modal>;
}
const styles=StyleSheet.create({
  backdrop:{flex:1,justifyContent:'center',padding:20,backgroundColor:'rgba(0,0,0,0.5)'},
  card:{alignSelf:'center',width:'100%',maxWidth:560,maxHeight:'82%',padding:18,borderRadius:16,gap:12},
  title:{fontSize:19,fontWeight:'600'},
  excerpt:{paddingVertical:10,borderBottomWidth:StyleSheet.hairlineWidth,gap:4},
  close:{minHeight:44,alignItems:'center',justifyContent:'center'},
});
