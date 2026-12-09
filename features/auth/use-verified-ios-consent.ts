import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { getActiveToken, getSession, IosAiSessionUpgradeError, isIosAiScopedToken, rotateIosAiSession } from '@/lib/auth';
import { GATEWAY_BASE_URL } from '@/lib/gateway-client';
import { createStagedIosReviewClient, IosReviewContractError } from './ios-review-transport-staged';
import { iosCloudCheckInEnabled, saveIosCloudCheckIn } from '@/features/agent/ios-cloud-check-in';
import type { ProposedConsentReceipt } from './ios-review-contract-proposal';

const gateway = createStagedIosReviewClient(GATEWAY_BASE_URL, (url, options) => fetch(url, options));

// Check actual Agent dispatches, including retry/continue, without sending
// prompts or attachments to the consent endpoints. Paired destinations must
// be explicitly attested as well; general Cloud permission is not enough.
export class IosAgentConsentRequired extends Error {
  constructor(public readonly paired: boolean) {
    super(paired ? 'Paired AI data sharing could not be verified. Nothing was sent.'
      : 'Review AI data sharing before sending. Nothing was sent.');
  }
}
export async function requireVerifiedIosAgentConsent(paired = false, cloudCheckIn = false) {
  if (Platform.OS !== 'ios') return;
  const op = new AbortController();
  const timer = setTimeout(() => op.abort(), 9000);
  try {
    const token = getActiveToken(await getSession());
    if (!isIosAiScopedToken(token) || !(await gateway.readConsent(token, op.signal, paired, cloudCheckIn)).accepted ||
      getActiveToken(await getSession()) !== token) throw new IosAgentConsentRequired(paired);
  } catch { throw new IosAgentConsentRequired(paired); }
  finally { clearTimeout(timer); }
}
type ViewState = { token: string; receipt: ProposedConsentReceipt | null; busy: boolean; error: string | null; recovery?: 'retry' | 'sign_in' | 'close' };
export function describeIosConsentFailure(error: unknown): { error: string; recovery: NonNullable<ViewState['recovery']> } {
  if (error instanceof IosAiSessionUpgradeError && error.reason === 'reauthenticate') {
    return { error: 'Sign in again to review AI data sharing. Your draft is still here.', recovery: 'sign_in' };
  }
  if (error instanceof IosReviewContractError && error.code === 'unsupported') {
    return { error: 'Cloud AI is not available for this iOS session yet. Nothing was sent, and your draft is still here.', recovery: 'close' };
  }
  if (error instanceof IosReviewContractError && error.code === 'version_changed') {
    return { error: 'The AI data notice changed. Review the new notice before sending.', recovery: 'retry' };
  }
  return { error: 'Could not verify AI data settings. Nothing was sent, and your draft is still here.', recovery: 'retry' };
}

export function useVerifiedIosConsent(token: string | undefined, visible: boolean, close: () => void) {
  const [state, setState] = useState<ViewState | null>(null);
  const [cloudCheckIn, setCloudCheckIn] = useState(false);
  const [ack, setAck] = useState<{ token: string; accepted: boolean } | null>(null);
  const operation = useRef<AbortController | null>(null);
  const currentToken = useRef(token);
  currentToken.current = token;
  const cancel = useCallback(() => { operation.current?.abort(); operation.current = null; }, []);
  const reset = useCallback(() => {
    cancel();
    if (token) setAck({ token, accepted: false });
    setState(null);
  }, [cancel, token]);
  const apply = useCallback((op: AbortController, accountToken: string, receipt: ProposedConsentReceipt) => {
    if (operation.current !== op || currentToken.current !== accountToken) return;
    setState({ token: accountToken, receipt, busy: false, error: null });
    setAck({ token: accountToken, accepted: receipt.accepted });
  }, []);
  const load = useCallback(async () => {
    if (Platform.OS !== 'ios' || !token) return;
    cancel();
    const op = new AbortController();
    operation.current = op;
    setState({token, receipt: null, busy: true, error: null});
    const timer = setTimeout(() => op.abort(), 9000);
    try {
      const current = await getSession();
      if (getActiveToken(current) !== token) throw new IosAiSessionUpgradeError('session_changed');
      if (current?.iosAiUpgradePending) throw new IosAiSessionUpgradeError('reauthenticate');
      if (!isIosAiScopedToken(token)) {
        if (!(await gateway.canUpgradeAiSession(token, op.signal))) throw new IosReviewContractError('unsupported');
        await rotateIosAiSession(token, () => gateway.upgradeAiSession(token, op.signal), op.signal);
        // A persisted replacement updates the account session and reruns this
        // effect. The predecessor must never fetch or accept a receipt.
        return;
      }
      const receipt = await gateway.readConsent(token, op.signal);
      const configured = receipt.cloudArchiveCheckIn && current?.email ? await iosCloudCheckInEnabled(current.email).catch(() => false) : false;
      if (getActiveToken(await getSession()) === token && operation.current === op && currentToken.current === token) {
        setCloudCheckIn(configured);
        apply(op, token, receipt);
      }
    }
    catch (error) {
      if (operation.current === op && currentToken.current === token) {
        setState({token, receipt: null, busy: false, ...describeIosConsentFailure(error)});
        setAck({token, accepted: false});
      }
    } finally { clearTimeout(timer); if (operation.current === op) operation.current = null; }
  }, [token, apply, cancel]);
  useEffect(() => {
    if (visible) void load();
    return cancel;
  }, [token, visible, load, cancel]);

  const decide = useCallback(async (decision: 'accept' | 'withdraw') => {
    const receipt = state?.token === token ? state?.receipt : null;
    if (Platform.OS !== 'ios' || !token || !isIosAiScopedToken(token) || !receipt || operation.current) return;
    const op = new AbortController();
    operation.current = op;
    // If a consent change cannot be verified, don't trust the old receipt.
    setAck({ token, accepted: false });
    setState({token, receipt, busy: true, error: null});
    const timer = setTimeout(() => op.abort(), 12000);
    try {
      const current = await getSession();
      if (getActiveToken(current) !== token) throw new IosAiSessionUpgradeError('session_changed');
      const next = await gateway.decideConsent(token, receipt.policyVersion, decision, op.signal);
      if (getActiveToken(await getSession()) !== token) throw new IosAiSessionUpgradeError('session_changed');
      if (current?.email && (decision === 'withdraw' || next.cloudArchiveCheckIn)) {
        await saveIosCloudCheckIn(current.email, decision === 'accept' && cloudCheckIn).catch(() => setCloudCheckIn(false));
      }
      apply(op, token, next);
      if (operation.current === op && currentToken.current === token) close();
    } catch (error) {
      if (operation.current === op && currentToken.current === token) {
        setState({token, receipt: null, busy: false, ...describeIosConsentFailure(error)});
      }
    } finally { clearTimeout(timer); if (operation.current === op) operation.current = null; }
  }, [state, token, apply, close, cloudCheckIn]);
  const toggleCloudCheckIn = useCallback(async (enabled: boolean) => {
    if (Platform.OS !== 'ios' || !token || state?.token !== token || !state.receipt?.cloudArchiveCheckIn || operation.current) return;
    if (!state.receipt.accepted) { setCloudCheckIn(enabled); return; }
    const session = await getSession();
    if (!session || session.token !== token || currentToken.current !== token) return;
    try {
      await saveIosCloudCheckIn(session.email, enabled);
      if (currentToken.current === token) setCloudCheckIn(enabled);
    } catch {
      setState(previous => previous?.token === token ? {...previous,error:'Could not save automatic Cloud check-ins.'} : previous);
    }
  }, [state, token]);

  return { accepted: Boolean(token && isIosAiScopedToken(token) && ack?.token === token && ack.accepted),
    state: token && state?.token === token ? state : null, load, decide, reset, cloudCheckIn, toggleCloudCheckIn };
}
