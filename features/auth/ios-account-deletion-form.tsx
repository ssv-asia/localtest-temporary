import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { uuid } from 'expo-modules-core';
import { createStagedIosReviewClient, IosReviewContractError } from './ios-review-transport-staged';
import { getSession } from '@/lib/auth';
import { GATEWAY_BASE_URL } from '@/lib/gateway-client';
import { canShowDeletionReceipt, deletionOwner, IOS_DELETION_ATTEMPT_KEY as ATTEMPT_KEY, IOS_DELETION_RECEIPT_KEY as RECEIPT_KEY, readIosDeletionRecovery, type DeletionAttempt, type DeletionReceipt } from './ios-deletion-recovery';
import { openExternalUrl } from '@/lib/open-external-url';

const APPLE_REVOKE_ACCESS_HELP_URL = 'https://support.apple.com/en-us/102571';
const api = createStagedIosReviewClient(GATEWAY_BASE_URL, (url, options) => fetch(url, options));
type Props = { token: string | undefined; account: string | undefined; onClose: () => void;
  onAccepted: (result: { deadlineAt?: number; receiptSaved: boolean }) => Promise<void>; colors: { text: string; textSecondary: string; border: string; errorColor: string } };

export function IosAccountDeletionForm({ token, account, onClose, onAccepted, colors }: Props) {
  const [storedReceipt, setReceipt] = useState<DeletionReceipt | null>(null);
  const [attempt, setAttempt] = useState<DeletionAttempt | null>(null);
  const [checked, setChecked] = useState<{ account: string | undefined; token: string | undefined; failed: boolean } | null>(null);
  const [verification, setVerification] = useState<{ operationId: string; state: 'pending' | 'completed' | 'needs_attention'; deadlineAt?: number; appleRevocation?: 'manual_required' } | null>(null);
  const receipt = canShowDeletionReceipt(storedReceipt, account) ? storedReceipt : null;
  const matched = receipt && verification?.operationId === receipt.operationId ? verification : null;
  const status = matched?.state ?? null;
  const appleRevocationRequired = matched?.appleRevocation === 'manual_required';
  const storageReady = !!checked && checked.account === account && checked.token === token;
  const canStart = storageReady && !checked.failed && !receipt && !attempt;
  const confirmationOpen = useRef(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const sessionRef = useRef({ token, account });
  sessionRef.current = { token, account };
  useEffect(() => () => { operation.current?.abort(); operation.current = null; }, []);
  useEffect(() => {
    let active = true;
    setMessage('');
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

  const perform = async (work: (signal: AbortSignal) => Promise<void>, errorMessage: string | (() => string)) => {
    if (operation.current) return;
    const op = new AbortController();
    operation.current = op;
    setMessage('');
    setBusy(true);
    const timer = setTimeout(() => op.abort(), 16000);
    try { await work(op.signal); }
    catch (error) {
      if (operation.current === op) setMessage(error instanceof IosReviewContractError && error.code === 'unsupported'
        ? 'Secure deletion is not available from this Gateway yet. No deletion request was sent.'
        : error instanceof IosReviewContractError && error.code === 'reauthenticate'
          ? 'Sign in again, then return here. If you used Sign in with Apple, use it again. No deletion request was sent.'
          : typeof errorMessage === 'function' ? errorMessage() : errorMessage);
    } finally {
      clearTimeout(timer);
      if (operation.current === op) { operation.current = null; setBusy(false); }
    }
  };
  const submit = () => {
    if (!token || !account || !canStart || operation.current || confirmationOpen.current) return;
    confirmationOpen.current = true;
    Alert.alert('Delete Expert AI account?', 'This permanently closes your Expert AI account and requests removal of its data. Cleanup may take up to 30 days. This does not cancel an Apple subscription or remove device-only notes or files in your personal GitHub repositories.', [
      { text: 'Cancel', style: 'cancel', onPress: () => { confirmationOpen.current = false; } },
      { text: 'Delete Account', style: 'destructive', onPress: () => {
        confirmationOpen.current = false;
        if (sessionRef.current.token !== token) return;
        let dispatched = false;
        void perform(async (signal) => {
          const prior = await readIosDeletionRecovery(SecureStore, account);
          if (prior.receipt) { setReceipt(prior.receipt); return; }
          if (prior.attempt) { setAttempt(prior.attempt); return; }
          if (prior.unreadable) throw new IosReviewContractError('invalid_receipt');
          const owner = deletionOwner(account);
          if (!owner || signal.aborted || sessionRef.current.token !== token) return;
          const grant = await api.authorizeDeletionFromRecentSession(token, signal);
          if (signal.aborted || sessionRef.current.token !== token || (await getSession())?.token !== token) return;
          const requestId = uuid.v4();
          const marker = { owner, requestId };
          // Only persist an opaque request ID, never the original session or deletion grant.
          await SecureStore.setItemAsync(ATTEMPT_KEY, JSON.stringify(marker));
          if (signal.aborted || sessionRef.current.token !== token || (await getSession())?.token !== token) return;
          setAttempt(marker);
          dispatched = true;
          const accepted = await api.beginDeletion(token, grant, requestId, true, signal);
          const scoped = {owner, operationId: accepted.operationId, statusToken: accepted.statusToken};
          if (sessionRef.current.token === token) {
            setReceipt(scoped);
            setVerification(null);
          }
          let receiptSaved = false;
          try {
            await SecureStore.setItemAsync(RECEIPT_KEY, JSON.stringify(scoped));
            receiptSaved = true;
            await SecureStore.deleteItemAsync(ATTEMPT_KEY);
          } catch {
            if (sessionRef.current.token === token) setMessage('This iPhone could not save the status receipt. Keep this screen open to check status.');
          }
          if (sessionRef.current.token !== token || (await getSession())?.token !== token) return;
          await onAccepted({ deadlineAt: accepted.deadlineAt, receiptSaved }).catch(() => { setMessage('This iPhone could not clear the current sign-in after receiving the deletion receipt. Close Expert AI before continuing.'); });
        }, () => dispatched
          ? 'Could not verify whether the request was received. No additional request was sent. Use the support reference below if you do not have a status receipt.'
          : 'Could not verify your sign-in. No deletion request was sent.');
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
        {status === 'completed' ? 'Your Expert AI account has been deleted.'
          : status === 'needs_attention' ? 'Your deletion needs attention and is not complete. Contact Expert AI support.'
          : status === 'pending' ? matched?.deadlineAt
            ? 'Deletion is underway. Expected completion by ' + new Date(matched.deadlineAt).toLocaleDateString() + '.'
            : 'Expert AI received your deletion request. It is pending, not complete.'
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
      <Text style={{color:colors.textSecondary}}>Permanently remove your Expert AI account and its associated data.</Text>
      {button('Delete Account…',submit,busy,true)}
    </> : <Text style={{color:colors.text}}>Sign in to request account deletion.</Text>}
    {busy ? <ActivityIndicator accessibilityLabel="Checking account deletion" /> : null}
    {message ? <Text accessibilityRole="alert" style={{color:colors.text}}>{message}</Text> : null}
    <Text style={{color:colors.textSecondary}}>Apple subscriptions are managed separately. Account deletion does not cancel an Apple subscription.</Text>
    {button('Back',onClose)}
  </ScrollView>;
}
const styles = StyleSheet.create({
  body:{gap:12,paddingVertical:10,paddingHorizontal:8}, title:{fontSize:18,fontWeight:'600'},
  action:{minHeight:44,paddingHorizontal:12,paddingVertical:8,borderWidth:StyleSheet.hairlineWidth,borderRadius:9,justifyContent:'center'},
});
