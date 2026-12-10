import { IOS_AI_SESSION_SCOPE, decodeConsentReceipt, decodeDeletionStart, decodeDeletionStatus, decodeReviewCapabilities } from './ios-review-contract-proposal';

/** Capability-gated protocol. An injected transport keeps the same request paths testable without live traffic. */
type Transport = (url: string, request: {
  method: 'GET' | 'POST'; headers: Record<string, string>; body?: string; signal?: AbortSignal;
  redirect: 'error'; cache: 'no-store';
}) => Promise<{ status: number; json(): Promise<unknown> }>;
type Code = 'reauthenticate' | 'unsupported' | 'unauthorized' | 'version_changed' | 'unavailable' | 'invalid_receipt';
export class IosReviewContractError extends Error {
  constructor(public readonly code: Code) { super(code); }
}
function fail(code: Code): never { throw new IosReviewContractError(code); }
function bearer(token: string) {
  if (typeof token !== 'string' || !/^[a-zA-Z\d._~+/=-]{8,4096}$/.test(token)) fail('unauthorized');
  return 'Bearer ' + token;
}

export function createStagedIosReviewClient(gatewayBase: string, transport: Transport) {
  const base = new URL(gatewayBase);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) fail('unavailable');
  const urlFor = (path: string) => new URL(path, base.origin).href;
  async function request(path: string, token: string, method: 'GET' | 'POST', signal?: AbortSignal, body?: Json, extraHeaders?: Record<string, string>) {
    const headers = { Authorization: bearer(token), Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders };
    let response: Awaited<ReturnType<Transport>>;
    try {
      response = await transport(urlFor(path), { method, headers, redirect: 'error', cache: 'no-store', signal,
        ...(body ? { body: JSON.stringify(body) } : {}) });
    } catch { return fail('unavailable'); }
    if (response.status === 401 || response.status === 403) return fail('unauthorized');
    if (response.status === 404) return fail('unsupported');
    if (response.status === 409) return fail('version_changed');
    if (![200, 202, 204].includes(response.status)) return fail('unavailable');
    let json: unknown;
    if (response.status !== 204) {
      try { json = await response.json(); } catch { return fail('invalid_receipt'); }
    }
    return { httpStatus: response.status, json };
  }
  async function capabilities(token: string, signal?: AbortSignal) {
    const { httpStatus, json } = await request('/account/capabilities', token, 'GET', signal);
    const capabilities = httpStatus === 200 && decodeReviewCapabilities(json);
    if (!capabilities) return fail('invalid_receipt');
    return capabilities;
  }
  async function consentReceipt(token: string, version: string, signal?: AbortSignal) {
    const { httpStatus, json } = await request('/v1/ai/consent', token, 'GET', signal);
    const valid = httpStatus === 200 && decodeConsentReceipt(json, version);
    if (!valid) return fail('invalid_receipt');
    return valid;
  }
  return {
    async canUpgradeAiSession(accountToken: string, signal?: AbortSignal) {
      const cap = await capabilities(accountToken, signal);
      return Boolean(cap.fullIosConsent && cap.consentVersion && cap.iosSessionUpgrade);
    },
    /** This POST can retire the bearer. The caller durably marks it pending before dispatch. */
    async upgradeAiSession(accountToken: string, signal?: AbortSignal) {
      try {
        const { httpStatus, json } = await request('/v1/ai/session', accountToken, 'POST', signal);
        const result = json as {scope?: unknown; token?: unknown} | null;
        if (httpStatus !== 200 || !result || result.scope !== IOS_AI_SESSION_SCOPE ||
            ('token' in result && typeof result.token !== 'string')) return fail('invalid_receipt');
        if (typeof result.token === 'string') bearer(result.token);
        return typeof result.token === 'string' ? result.token : null;
      } catch (error) {
        if (error instanceof IosReviewContractError && (error.code === 'version_changed' || error.code === 'unauthorized')) {
          return fail('reauthenticate');
        }
        throw error;
      }
    },
    async readForegroundConsent(accountToken: string, signal?: AbortSignal) {
      // A scoped session can read the Gateway's live receipt directly. Do
      // not require an unrelated capability request to succeed on every send.
      const { httpStatus, json } = await request('/v1/ai/consent', accountToken, 'GET', signal);
      const version = (json as { policyVersion?: unknown } | null)?.policyVersion;
      const receipt = httpStatus === 200 && typeof version === 'string' && decodeConsentReceipt(json, version);
      if (!receipt) return fail('invalid_receipt');
      return receipt;
    },
    async readConsent(accountToken: string, signal?: AbortSignal, paired = false, cloudCheckIn = false, purpose?: 'photo') {
      // Both are authenticated read-only requests; neither sends a draft or
      // writes consent. Match the live notice version before showing or using it.
      const [capResult, receiptResult] = await Promise.allSettled([
        capabilities(accountToken, signal),
        request(purpose === 'photo' ? '/v1/ai/consent?purpose=photo' : '/v1/ai/consent', accountToken, 'GET', signal),
      ]);
      if (capResult.status === 'rejected') throw capResult.reason;
      const cap = capResult.value;
      if (!cap.fullIosConsent || !cap.consentVersion || (paired && !cap.pairedIosConsent) || (cloudCheckIn && !cap.cloudArchiveCheckIn)) return fail('unsupported');
      if (receiptResult.status === 'rejected') throw receiptResult.reason;
      const { httpStatus, json } = receiptResult.value;
      const receipt = httpStatus === 200 && decodeConsentReceipt(json, cap.consentVersion);
      if (!receipt) return fail('invalid_receipt');
      return {...receipt, cloudArchiveCheckIn: cap.cloudArchiveCheckIn};
    },
    async decideConsent(accountToken: string, shownPolicyVersion: string, decision: 'accept' | 'withdraw', signal?: AbortSignal, purpose?: 'photo') {
      if (decision !== 'accept' && decision !== 'withdraw') return fail('unsupported');
      const cap = await capabilities(accountToken, signal);
      if (!cap.fullIosConsent || !cap.consentVersion || cap.consentVersion !== shownPolicyVersion) return fail('version_changed');
      const { httpStatus } = await request(purpose === 'photo' && decision === 'accept' ? '/v1/ai/consent?purpose=photo' : '/v1/ai/consent', accountToken, 'POST', signal,
        { policyVersion: shownPolicyVersion, decision });
      if (httpStatus !== 200 && httpStatus !== 204) return fail('invalid_receipt');
      const receipt = await consentReceipt(accountToken, shownPolicyVersion, signal);
      if (receipt.accepted !== (decision === 'accept')) return fail('invalid_receipt');
      return {...receipt, cloudArchiveCheckIn: cap.cloudArchiveCheckIn};
    },
    async authorizeDeletionFromRecentSession(accountToken: string, signal?: AbortSignal) {
      try {
        const cap = await capabilities(accountToken, signal);
        if (!cap.verifiedDeletion || !cap.deletionSessionGrant) return fail('unsupported');
        const { httpStatus, json } = await request('/account/deletion/reauth/session', accountToken, 'POST', signal, {confirmation: 'DELETE'});
        const value = json as { deletionGrant?: unknown } | null;
        if (httpStatus !== 200 || !value || typeof value.deletionGrant !== 'string') return fail('invalid_receipt');
        bearer(value.deletionGrant);
        return value.deletionGrant;
      } catch (error) {
        if (error instanceof IosReviewContractError && error.code === 'unauthorized') return fail('reauthenticate');
        throw error;
      }
    },
    async beginDeletion(accountToken: string, grant: string, requestId: string, userConfirmed: boolean, signal?: AbortSignal) {
      // Fresh authentication has to be checked by Gateway; no stored-session
      // fallback. A capability cannot substitute for a new confirmation.
      if (userConfirmed !== true) return fail('unsupported');
      bearer(grant);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) return fail('unsupported');
      // Capability was checked for this authenticated account before issuing
      // the one-time grant. Don't re-check here: a lost deletion response may
      // have revoked the session, and the server owns idempotent receipt recovery.
      const { httpStatus, json } = await request('/account/deletion', accountToken, 'POST', signal, undefined,
        { 'X-Deletion-Grant': grant, 'Idempotency-Key': requestId });
      const receipt = decodeDeletionStart(httpStatus, json, true, requestId);
      if (!receipt) return fail('invalid_receipt');
      return receipt;
    },
    async readDeletionStatus(scopedStatusToken: string, operationId: string, signal?: AbortSignal) {
      const { httpStatus, json } = await request('/account/deletion/status', scopedStatusToken, 'GET', signal);
      const receipt = decodeDeletionStatus(httpStatus, json, operationId);
      if (!receipt) return fail('invalid_receipt');
      return receipt;
    },
  };
}
type Json = Record<string, unknown>;
