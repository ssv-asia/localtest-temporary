import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { uuid } from 'expo-modules-core';
import { createStagedIosReviewClient, IosReviewContractError } from './ios-review-transport-staged';
import { GATEWAY_BASE_URL } from '@/lib/gateway-client';
import { APPLE_SUBSCRIPTIONS_URL } from './ios-account-management-actions';
import { openExternalUrl } from '@/lib/open-external-url';

type Receipt = { operationId: string; statusToken: string };
const RECEIPT_KEY = 'expert-ai.ios.account-deletion-receipt.v1';
const ATTEMPT_KEY = 'expert-ai.ios.account-deletion-attempt.v1';
const APPLE_REVOKE_ACCESS_HELP_URL = 'https://support.apple.com/en-us/102571';
const api = createStagedIosReviewClient(GATEWAY_BASE_URL, (url, options) => fetch(url, options));
type Props = { token: string | undefined; account: string | undefined; onClose: () => void;
  onAccepted: () => Promise<void>; colors: { text: string; textSecondary: string; border: string; errorColor: string } };

export function IosAccountDeletionForm({ token, account, onClose, onAccepted, colors }: Props) {
  const [challenge, setChallenge] = useState<string | null>(null);
  const [grant, setGrant] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [status, setStatus] = useState<'pending' | 'completed' | 'needs_attention' | null>(null);
  const [appleRevocationRequired, setAppleRevocationRequired] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const sessionRef = useRef({ token, account });
  sessionRef.current = { token, account };
  useEffect(() => () => { operation.current?.abort(); operation.current = null; }, []);
  useEffect(() => {
    if (account || token) return;
    let active = true;
    void SecureStore.getItemAsync(RECEIPT_KEY).then((raw) => {
      if (!active || !raw) return;
      const saved = JSON.parse(raw) as Receipt;
      if (typeof saved.operationId !== 'string' || typeof saved.statusToken !== 'string') return;
      setReceipt(saved);
      setStatus('pending');
      setAppleRevocationRequired(false);
    }).catch(() => {});
    return () => { active = false; };
  }, [account, token]);

  const perform = async (work: (signal: AbortSignal) => Promise<void>, errorMessage: string) => {
    if (operation.current) return;
    const op = new AbortController();
    operation.current = op;
    setMessage('');
    setBusy(true);
    const timer = setTimeout(() => op.abort(), 16000);
    try { await work(op.signal); }
    catch (error) {
      if (operation.current === op) setMessage(error instanceof IosReviewContractError && error.code === 'unsupported'
        ? 'Secure deletion is not available for this sign-in yet. No new deletion request was sent. Contact support if you need help.'
        : errorMessage);
    } finally {
      clearTimeout(timer);
      if (operation.current === op) { operation.current = null; setBusy(false); }
    }
  };
  const start = () => {
    if (!token || !account) return;
    void perform(async (signal) => {
      const id = await api.beginDeletionVerification(token, signal);
      if (signal.aborted || sessionRef.current.token !== token) return;
      setChallenge(id);
      setGrant(null);
      setCode('');
    }, 'Could not start verification. No deletion request was sent.');
  };
  const verify = () => {
    if (!token || !challenge || !/^\d{6}$/.test(code)) return;
    void perform(async (signal) => {
      const proof = await api.verifyDeletionCode(token, challenge, code, signal);
      if (signal.aborted || sessionRef.current.token !== token) return;
      setGrant(proof);
      setCode('');
    }, 'Could not verify the code. Check it, or request a new one.');
  };
  const submit = () => {
    if (!token || !account || !grant) return;
    Alert.alert('Delete Expert AI account?', 'This starts a permanent request to remove account data. It does not cancel your Apple subscription or delete notes stored only on this iPhone or files in your personal GitHub repositories.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete Account', style: 'destructive', onPress: () => {
        if (sessionRef.current.token !== token) return;
        void perform(async (signal) => {
          const raw = await SecureStore.getItemAsync(ATTEMPT_KEY);
          const prior = raw ? JSON.parse(raw) as { owner: string; requestId: string } : null;
          if (prior && prior.owner !== account) {
            setMessage('There is an unresolved deletion attempt for another sign-in on this device. Contact support before starting another.');
            return;
          }
          const requestId = prior?.requestId ?? uuid.v4();
          if (!prior) await SecureStore.setItemAsync(ATTEMPT_KEY, JSON.stringify({ owner: account, requestId }));
          if (signal.aborted || sessionRef.current.token !== token) return;
          const pending = await api.beginDeletion(token, grant, requestId, true, signal);
          setReceipt(pending);
          setStatus('pending');
          setAppleRevocationRequired(false);
          setGrant(null);
          try {
            await SecureStore.setItemAsync(RECEIPT_KEY, JSON.stringify({operationId: pending.operationId, statusToken: pending.statusToken}));
            await SecureStore.deleteItemAsync(ATTEMPT_KEY);
          } catch {
            setMessage('Deletion is pending, but this iPhone could not save the status receipt. Keep this screen open to check status.');
          }
          if (sessionRef.current.token !== token) return;
          await onAccepted().catch(() => { setMessage('Deletion is pending. This iPhone could not clear the current sign-in. Close Expert AI before continuing.'); });
        }, 'Could not confirm whether the request was received. This does not mean the account was deleted. Check again using the same request or contact support.');
      } },
    ]);
  };
  const refresh = () => {
    if (!receipt) return;
    void perform(async (signal) => {
      const next = await api.readDeletionStatus(receipt.statusToken, receipt.operationId, signal);
      if (!signal.aborted) {
        setStatus(next.state);
        setAppleRevocationRequired(next.state === 'completed' && next.appleRevocation === 'manual_required');
      }
    }, 'Could not verify the deletion status. No additional deletion request was sent.');
  };
  const button = (label: string, onPress: () => void, disabled = busy, destructive = false) => (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
      onPress={onPress} style={[styles.action,{borderColor:colors.border,opacity:disabled ? 0.5 : 1}]}>
      <Text style={{color:destructive ? colors.errorColor : colors.text}}>{label}</Text>
    </Pressable>
  );
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
    <Text accessibilityRole="header" style={[styles.title,{color:colors.text}]}>Delete Account</Text>
    {receipt ? <>
      <Text accessibilityRole="alert" style={{color:colors.text}}>
        {status === 'completed' ? 'Expert AI confirmed that your account deletion is complete.'
          : status === 'needs_attention' ? 'Your deletion needs attention and is not complete. Contact Expert AI support.'
          : 'Expert AI received your deletion request. It is pending, not complete.'}
      </Text>
      {status === 'completed' && appleRevocationRequired ? <>
        <Text style={{color:colors.textSecondary}}>Your Expert AI account is deleted. To disconnect Sign in with Apple, remove Expert AI from your Apple Account settings.</Text>
        <Pressable accessibilityRole="link" style={styles.action}
          onPress={() => void openExternalUrl(APPLE_REVOKE_ACCESS_HELP_URL, 'Apple sign-in help')}>
          <Text style={{color:colors.text,textDecorationLine:'underline'}}>How to disconnect Sign in with Apple</Text>
        </Pressable>
      </> : null}
      {status !== 'completed' ? button('Check deletion status',refresh) : null}
    </> : token && account ? <>
      <Text style={{color:colors.textSecondary}}>Verify with a one-time code sent to your verified account email. This does not delete anything until you confirm separately.</Text>
      {!challenge ? button('Send verification code', start) : !grant ? <>
        <TextInput accessibilityLabel="Six-digit verification code" value={code}
          onChangeText={(v) => setCode(v.replace(/\D/g,'').slice(0,6))} keyboardType="number-pad"
          textContentType="oneTimeCode" editable={!busy} placeholder="123456"
          placeholderTextColor={colors.textSecondary} style={[styles.action,{color:colors.text,borderColor:colors.border}]} />
        {button('Verify code',verify,busy || code.length !== 6)}
        {button('Request another code',start)}
      </> : <>
        {button('Review and confirm deletion',submit,busy,true)}
        {button('Request a fresh verification code',start)}
      </>}
    </> : <Text style={{color:colors.text}}>Sign in to request account deletion.</Text>}
    {busy ? <ActivityIndicator accessibilityLabel="Checking account deletion" /> : null}
    {message ? <Text accessibilityRole="alert" style={{color:colors.text}}>{message}</Text> : null}
    <Text style={{color:colors.textSecondary}}>Apple subscriptions are managed separately. Account deletion does not cancel an Apple subscription.</Text>
    <Pressable accessibilityRole="link" style={styles.action} onPress={() => void openExternalUrl(APPLE_SUBSCRIPTIONS_URL, 'Apple Subscriptions')}>
      <Text style={{color:colors.text,textDecorationLine:'underline'}}>Manage Apple Subscription</Text>
    </Pressable>
    {button('Back',onClose)}
  </ScrollView>;
}
const styles = StyleSheet.create({
  body:{gap:12,paddingVertical:10,paddingHorizontal:8}, title:{fontSize:18,fontWeight:'600'},
  action:{minHeight:44,paddingHorizontal:12,paddingVertical:8,borderWidth:StyleSheet.hairlineWidth,borderRadius:9,justifyContent:'center'},
});
