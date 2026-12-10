import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getSession, isIosAiScopedToken } from '@/lib/auth';
import { GATEWAY_BASE_URL } from '@/lib/gateway-client';
import { Colors } from '@/constants/theme';
import { decodeVaultCards, decodeVaultApproval, decodeVaultAnswer, vaultError, type VaultCard, type VaultLookup, type VaultApproval, type VaultAnswer } from './vault-lookup-contract';

type Results = { token: string; scope?: string; kind: VaultLookup['vault']; busy?: boolean; cards?: VaultCard[]; error?: string; intent?:VaultLookup; answerReady?:boolean; approval?:VaultApproval; answer?:VaultAnswer };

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
      const activeToken = (await getSession())?.token;
      if (!current()) return;
      if (activeToken !== issued) {
        setState({...resultBase,error:vaultError('unauthorized')});
        return;
      }
      const response = await fetch(GATEWAY_BASE_URL + '/v1/vault/search', {
        method:'POST', redirect:'error', signal:op.signal,
        headers:{Authorization:'Bearer ' + issued,'Content-Type':'application/json','Cache-Control':'no-store'},
        body:JSON.stringify(intent),
      });
      const json = await response.json().catch(() => null);
      if (!current()) return;
      const responseToken = (await getSession())?.token;
      if (!current()) return;
      if (responseToken !== issued || response.status === 401) {
        setState({...resultBase,error:vaultError('unauthorized')});
        return;
      }
      if (!response.ok) {
        const code = typeof json?.error === 'string' ? json.error : json?.error?.code ?? json?.code;
        setState({...resultBase,error:vaultError(code)});
        return;
      }
      setState({...resultBase, intent, answerReady:json?.aiSynthesisReady===true, cards:decodeVaultCards(json,intent.vault)});
    } catch {
      if (current()) setState({...resultBase,error:vaultError(null)});
    } finally {
      clearTimeout(timer);
      if (pending.current === op) pending.current = null;
    }
  }, [token, scope]);

  const synthesize = useCallback(async (mode: 'prepare'|'accept') => {
    const base = state;
    if (!base || !token || base.token !== token || base.scope !== scope || !base.intent || !base.answerReady ||
        base.answer || pending.current || !isIosAiScopedToken(token) || (mode === 'accept' && !base.approval)) return;
    const approval = base.approval;
    if (mode === 'accept' && (!approval || approval.expiresAt <= Date.now())) {
      setState({...base, approval:undefined, error:'That approval expired. Review the sharing information again.'});
      return;
    }
    const op = new AbortController();
    const timer = setTimeout(() => op.abort(), mode === 'accept' ? 45000 : 12000);
    pending.current = op;
    setState({...base, busy:true, error:undefined, approval:mode === 'accept' ? undefined : base.approval});
    const current = () => pending.current === op && latest.current.token === token && latest.current.scope === scope;
    try {
      const activeToken = (await getSession())?.token;
      if (!current()) return;
      if (activeToken !== token) {
        setState({token,scope,kind:base.kind,error:vaultError('unauthorized')});
        return;
      }
      const response = await fetch(GATEWAY_BASE_URL + (mode === 'prepare' ? '/v1/vault/answer/prepare' : '/v1/vault/answer'), {
        method:'POST', redirect:'error', signal:op.signal,
        headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json','Cache-Control':'no-store'},
        body:JSON.stringify(mode === 'prepare' ? base.intent : {approvalToken:approval!.approvalToken,decision:'accept'}),
      });
      const body = await response.json().catch(() => null);
      if (!current()) return;
      const responseToken = (await getSession())?.token;
      if (!current()) return;
      if (responseToken !== token || response.status === 401) {
        setState({token,scope,kind:base.kind,error:vaultError('unauthorized')});
        return;
      }
      if (!response.ok) {
        setState({...base, busy:false, approval:undefined, error:response.status === 409 ? 'This request expired or the sources changed. Review the sharing information again.' :
          'Could not complete this vault answer. Your sources are still here.'});
        return;
      }
      if (mode === 'prepare') setState({...base,busy:false,error:undefined,approval:decodeVaultApproval(body,base.kind)});
      else setState({...base,busy:false,error:undefined,approval:undefined,answer:decodeVaultAnswer(body,base.kind)});
    } catch {
      if (current()) setState({...base,busy:false,approval:undefined,error:'Could not verify a vault answer. Your sources are still here.'});
    } finally {
      clearTimeout(timer);
      if (pending.current === op) pending.current = null;
    }
  }, [scope, state, token]);
  const dismissApproval = useCallback(() => setState(previous=>previous && {...previous,approval:undefined,error:undefined}), []);
  return {lookup,close,synthesize,dismissApproval,state:state?.token === (token ?? '') && state.scope === scope ? state : null};
}

export function IosVaultLookupSheet({ state, close, isDark, synthesize, dismissApproval }: { state: Results | null; close: () => void; isDark: boolean; synthesize: (mode: 'prepare'|'accept')=>Promise<void>; dismissApproval:()=>void }) {
  const c = Colors[isDark?'dark':'light'];
  return <Modal visible={!!state} transparent animationType="fade" onRequestClose={close}>
    <View style={styles.backdrop}>
      <View accessibilityViewIsModal style={[styles.card,{backgroundColor:c.background}]}>
        <Text accessibilityRole="header" style={[styles.title,{color:c.text}]}>{state?.kind === 'ssv' ? 'Private ssv vault' : 'AEC vault'}</Text>
        {!state?.approval ? <Text style={{color:c.textSecondary}}>Searching the vault returns source excerpts without sending them to OpenRouter. An AI answer is a separate choice.</Text> : null}
        {state?.busy ? <ActivityIndicator accessibilityLabel="Working on vault request" color={c.tint} /> : null}
        {state?.error ? <Text accessibilityRole="alert" style={{color:c.text}}>{state.error}</Text> : null}
        {state?.approval ? <ScrollView style={{flexShrink:1}}>
          <Text accessibilityRole="header" style={[styles.title,{color:c.text}]}>Allow AI for this vault answer?</Text>
          <Text style={{color:c.text}}>The Expert AI Gateway will send your question and matching excerpts from this vault to OpenRouter to generate one answer. The answer comes back through the Gateway.</Text>
          <Text selectable style={{color:c.text,fontWeight:'600'}}>{state.intent?.query}</Text>
          {state.approval.dataCategories.map((item,i)=><Text key={i} style={{color:c.textSecondary}}>{item}</Text>)}
          {state.approval.recipients.map((item,i)=><Text key={i} style={{color:c.textSecondary}}>{item.name}: {item.purpose}</Text>)}
        </ScrollView> : state?.answer ? <ScrollView style={{flexShrink:1}}>
          <Text accessibilityRole="header" style={[styles.title,{color:c.text}]}>Answer from the vault</Text>
          <Text selectable style={{color:c.text,lineHeight:22}}>{state.answer.answer}</Text>
          <Text accessibilityRole="header" style={{color:c.text,fontWeight:'600'}}>Sources</Text>
          {state.answer.sources.map(source=><Text key={source.index} style={{color:c.textSecondary}}>[{source.index}] {source.source}</Text>)}
        </ScrollView> : state?.cards ? <ScrollView style={{flexShrink:1}}>
          {state.cards.length === 0 ? <Text style={{color:c.text}}>No matching sources. Try a different term.</Text> : state.cards.map((card,index)=><View key={index} style={[styles.excerpt,{borderColor:c.border}]}>
            <Text accessibilityRole="header" style={{color:c.text,fontWeight:'600'}}>{card.source}</Text>
            <Text selectable style={{color:c.text,lineHeight:21}}>{card.excerpt}</Text>
          </View>)}
        </ScrollView> : null}
        {state?.approval && !state.busy ? <>
          <Pressable onPress={()=>{void synthesize('accept');}} accessibilityRole="button" style={styles.close}><Text style={{color:c.tint,fontWeight:'600'}}>Allow and answer this time</Text></Pressable>
          <Pressable onPress={dismissApproval} accessibilityRole="button" style={styles.close}><Text style={{color:c.text}}>Not now</Text></Pressable>
        </> : state?.answerReady && !state.answer && !state.busy && state.cards?.length ? <Pressable onPress={()=>{void synthesize('prepare');}} accessibilityRole="button" style={styles.close}><Text style={{color:c.tint,fontWeight:'600'}}>Answer with AI</Text></Pressable> : null}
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
