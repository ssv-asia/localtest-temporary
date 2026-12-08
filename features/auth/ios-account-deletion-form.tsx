import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { uuid } from 'expo-modules-core';
import { createStagedIosReviewClient, IosReviewContractError } from './ios-review-transport-staged';
import { getSession } from '@/lib/auth';
import { GATEWAY_BASE_URL } from '@/lib/gateway-client';
import { APPLE_SUBSCRIPTIONS_URL } from './ios-account-management-actions';
import { canShowDeletionReceipt, deletionOwner, IOS_DELETION_ATTEMPT_KEY as ATTEMPT_KEY, IOS_DELETION_RECEIPT_KEY as RECEIPT_KEY, readIosDeletionRecovery, type DeletionAttempt, type DeletionReceipt } from './ios-deletion-recovery';
import { openExternalUrl } from '@/lib/open-external-url';

const APPLE_REVOKE_ACCESS_HELP_URL = 'https://support.apple.com/en-us/102571';
const api = createStagedIosReviewClient(GATEWAY_BASE_URL, (url, options) => fetch(url, options));
type Props = { token: string | undefined; account: string | undefined; onClose: () => void;
  onAccepted: () => Promise<void>; colors: { text: string; textSecondary: string; border: string; errorColor: string } };

export function IosAccountDeletionForm({ token, account, onClose, onAccepted, colors }: Props) {
  const [challenge, setChallenge] = useState<string | null>(null);
  const [grant, setGrant] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [storedReceipt, setReceipt] = useState<DeletionReceipt | null>(null);
  const [attempt, setAttempt] = useState<DeletionAttempt | null>(null);
  const [checked, setChecked] = useState<{ account: string | undefined; token: string | undefined; failed: boolean } | null>(null);
  const [verification, setVerification] = useState<{ operationId: string; state: 'pending' | 'completed' | 'needs_attention'; appleRevocation?: 'manual_required' } | null>(null);
  const receipt = canShowDeletionReceipt(storedReceipt, account) ? storedReceipt : null;
  const matched = receipt && verification?.operationId === receipt.operationId ? verification : null;
  const status = matched?.state ?? null;
  const appleRevocationRequired = matched?.appleRevocation === 'manual_required';
  const storageReady = !!checked && checked.account === account && checked.token === token;
  const canStart = storageReady && !checked.failed && !receipt && !attempt;
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const sessionRef = useRef({ token, account });
  sessionRef.current = { token, account };
  useEffect(() => () => { operation.current?.abort(); operation.current = null; }, []);
  useEffect(() => {
    let active = true;
    setChallenge(null);
    setGrant(null);
    setCode('');
    setBusy(false);
    setChecked(null);
    void readIosDeletionRecovery(SecureStore, account).then(saved => {
      if (!active) return;
      setAttempt(saved.attempt);
      setReceipt(inMemory => saved.receipt ?? (canShowDeletionReceipt(inMemory, account) ? inMemory : null));
      setChecked({account, token, failed: saved.unreadable});
    }).catch(() => {
      if (active) setChecked({account, token, failed: true});
    });
    return () => { active = false; operation.current?.abort(); operation.current = null; };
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
    if (!token || !account || !canStart) return;
    void perform(async (signal) => {
      const id = await api.beginDeletionVerification(token, signal);
      if (signal.aborted || sessionRef.current.token !== token) return;
      setChallenge(id);
      setGrant(null);
      setCode('');
    }, 'Could not start verification. No deletion request was sent.');
  };
  const verify = () => {
    if (!token || !canStart || !challenge || !/^\d{6}$/.test(code)) return;
    void perform(async (signal) => {
      const proof = await api.verifyDeletionCode(token, challenge, code, signal);
      if (signal.aborted || sessionRef.current.token !== token) return;
      setGrant(proof);
      setCode('');
    }, 'Could not verify the code. Check it, or request a new one.');
  };
  const submit = () => {
    if (!token || !account || !grant || !canStart) return;
    Alert.alert('Delete Expert AI account?', 'This starts a permanent request to remove account data. It does not cancel your Apple subscription or delete notes stored only on this iPhone or files in your personal GitHub repositories.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete Account', style: 'destructive', onPress: () => {
        if (sessionRef.current.token !== token) return;
        void perform(async (signal) => {
          const prior = await readIosDeletionRecovery(SecureStore, account);
          if (prior.receipt) { setReceipt(prior.receipt); return; }
          if (prior.attempt) { setAttempt(prior.attempt); return; }
          if (prior.unreadable) throw new IosReviewContractError('invalid_receipt');
          const owner = deletionOwner(account);
          if (!owner || signal.aborted || sessionRef.current.token !== token) return;
          const requestId = uuid.v4();
          const marker = { owner, requestId };
          // Only persist an opaque request ID, never the original session or OTP grant.
          await SecureStore.setItemAsync(ATTEMPT_KEY, JSON.stringify(marker));
          if (signal.aborted || sessionRef.current.token !== token || (await getSession())?.token !== token) return;
          setAttempt(marker);
          setGrant(null);
          const accepted = await api.beginDeletion(token, grant, requestId, true, signal);
          const scoped = {owner, operationId: accepted.operationId, statusToken: accepted.statusToken};
          if (sessionRef.current.token === token) {
            setReceipt(scoped);
            setVerification(null);
          }
          try {
            await SecureStore.setItemAsync(RECEIPT_KEY, JSON.stringify(scoped));
            await SecureStore.deleteItemAsync(ATTEMPT_KEY);
          } catch {
            if (sessionRef.current.token === token) setMessage('This iPhone could not save the status receipt. Keep this screen open to check status.');
          }
          if (sessionRef.current.token !== token || (await getSession())?.token !== token) return;
          await onAccepted().catch(() => { setMessage('This iPhone could not clear the current sign-in after receiving the deletion receipt. Close Expert AI before continuing.'); });
        }, 'Could not verify whether the request was received. No additional request was sent. Contact Expert AI support with the reference below if you do not have a status receipt.');
      } },
    ]);
  };
  const refresh = () => {
    if (!receipt) return;
    void perform(async (signal) => {
      const next = await api.readDeletionStatus(receipt.statusToken, receipt.operationId, signal);
      if (!signal.aborted && canShowDeletionReceipt(receipt, sessionRef.current.account)) setVerification(next);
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
          : status === 'pending' ? 'Expert AI received your deletion request. It is pending, not complete.'
          : 'A deletion receipt is available. Check its status to see what Expert AI has confirmed.'}
      </Text>
      {status === 'completed' && appleRevocationRequired ? <>
        <Text style={{color:colors.textSecondary}}>Your Expert AI account is deleted. To disconnect Sign in with Apple, remove Expert AI from your Apple Account settings.</Text>
        <Pressable accessibilityRole="link" style={styles.action}
          onPress={() => void openExternalUrl(APPLE_REVOKE_ACCESS_HELP_URL, 'Apple sign-in help')}>
          <Text style={{color:colors.text,textDecorationLine:'underline'}}>How to disconnect Sign in with Apple</Text>
        </Pressable>
      </> : null}
      {status !== 'completed' ? button('Check deletion status',refresh) : null}
    </> : storageReady && checked.failed ? <Text style={{color:colors.text}}>Could not load deletion information on this iPhone. No new request was sent. Reopen this screen or contact Expert AI support.</Text>
    : !storageReady ? <ActivityIndicator accessibilityLabel="Checking for a saved deletion receipt" />
    : attempt ? <>
      <Text accessibilityRole="alert" style={{color:colors.text}}>This iPhone cannot verify whether a previous deletion request was received. It will not submit another request automatically.</Text>
      {!account || deletionOwner(account) === attempt.owner
        ? <Text selectable style={{color:colors.textSecondary}}>Support reference: {attempt.requestId}</Text>
        : <Text style={{color:colors.textSecondary}}>The unresolved request belongs to a different sign-in on this iPhone.</Text>}
      <Text style={{color:colors.textSecondary}}>Contact Expert AI support if you cannot check a saved receipt.</Text>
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
