import type { IosAiPermission } from '@/features/auth/use-verified-ios-consent';

type Availability = 'ready' | 'empty' | 'not_entitled' | 'unavailable';
type VaultSearchQuota = { remaining: number; daily: number };
export type VaultAccessStatus = { aec: Availability; ssv: Availability; inlineAec: boolean; quota?: VaultSearchQuota };
export type IosAecSettingsStatus =
  | { kind: 'signed-out' | 'review-session' | 'checking' | 'reauthenticate' | 'unavailable' }
  | { kind: 'loaded'; access: VaultAccessStatus; permission: IosAiPermission };

function availabilityValue(value: unknown): value is Availability {
  return value === 'ready' || value === 'empty' || value === 'not_entitled' || value === 'unavailable';
}

export function decodeVaultAccessStatus(body: unknown): VaultAccessStatus {
  const data = body as { ok?: unknown; aiSynthesis?: unknown; aec?: unknown; ssv?: unknown;
    availability?: { aec?: unknown; ssv?: unknown }; aiSynthesisReady?: { aec?: unknown };
    freeRemaining?: unknown; freeDaily?: unknown; prepaidEnabled?: unknown } | null;
  const aec = data?.availability?.aec;
  const ssv = data?.availability?.ssv;
  if (data?.ok !== true || data.aiSynthesis !== false || !availabilityValue(aec) || !availabilityValue(ssv)
      || data.aec !== (aec === 'ready') || data.ssv !== (ssv === 'ready')) {
    throw new Error('Unverified vault status');
  }
  // The legacy API exposed index status, not whether it could generate an
  // inline answer. Never treat its ready flag as synthesis capability.
  const inlineAec = aec === 'ready' && data.aiSynthesisReady?.aec === true;
  const { freeRemaining, freeDaily } = data;
  const quota = (inlineAec || ssv === 'ready') && data.prepaidEnabled === false &&
    typeof freeRemaining === 'number' && Number.isSafeInteger(freeRemaining) && freeRemaining >= 0 &&
    typeof freeDaily === 'number' && Number.isSafeInteger(freeDaily) && freeDaily > 0 && freeRemaining <= freeDaily
    ? { remaining: freeRemaining, daily: freeDaily } : undefined;
  return { aec, ssv, inlineAec, ...(quota ? { quota } : {}) };
}

export async function readIosAecSettingsStatus({
  gateway, token, signal, currentToken, readPermission, fetcher = fetch,
}: {
  gateway: string; token: string; signal: AbortSignal; currentToken: () => Promise<string>;
  readPermission(token: string, signal: AbortSignal): Promise<IosAiPermission>; fetcher?: typeof fetch;
}): Promise<IosAecSettingsStatus> {
  const current = async () => !signal.aborted && (await currentToken()) === token && !signal.aborted;
  try {
    if (!token || !await current()) return { kind: 'unavailable' };
    const response = await fetcher(new URL('/v1/vault/access', gateway).href, {
      method: 'GET', signal, redirect: 'error',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'Cache-Control': 'no-store' },
    });
    if (!await current()) return { kind: 'unavailable' };
    if (response.status === 401) return { kind: 'reauthenticate' };
    if (!response.ok || !/\bno-store\b/i.test(response.headers.get('cache-control') ?? '')) return { kind: 'unavailable' };
    const access = decodeVaultAccessStatus(await response.json());
    if (!await current()) return { kind: 'unavailable' };
    const permission = access.inlineAec ? await readPermission(token, signal) : 'unavailable';
    if (!await current()) return { kind: 'unavailable' };
    return { kind: 'loaded', access, permission };
  } catch {
    return { kind: 'unavailable' };
  }
}

export function describeIosAecSettings(status: IosAecSettingsStatus): { headline: string; description: string; privateHint?: string; quota?: VaultSearchQuota } {
  if (status.kind === 'signed-out') return { headline: 'Sign in required', description: 'Sign in to check architecture and construction knowledge access for your account.' };
  if (status.kind === 'review-session') return { headline: 'Review AI data sharing', description: 'Open Simple Chat and review AI data sharing to finish setting up this iOS session.' };
  if (status.kind === 'checking') return { headline: 'Checking access…', description: 'Verifying the AEC index and access for your current account.' };
  if (status.kind === 'reauthenticate') return { headline: 'Sign in again', description: 'Expert AI could not verify this session.' };
  if (status.kind !== 'loaded') return { headline: 'Access not verified', description: 'Could not check the Gateway. Try refreshing when connected.' };
  const { access, permission } = status;
  const privateHint = access.ssv === 'ready' ? 'Private ssv vault is available for this account. Type /ssv to look up source excerpts separately.'
    : access.ssv === 'empty' ? 'The private ssv vault is not indexed yet.'
    : access.ssv === 'unavailable' ? 'The Gateway could not check the private ssv vault. Try again later.'
    : undefined;
  // Public AEC synthesis uses the same daily search counter as authorized
  // private source lookups. It is not a credit balance or a model usage meter.
  const quota = access.ssv === 'ready' || (access.inlineAec && permission === 'accepted') ? access.quota : undefined;
  const accountStatus = { privateHint, quota };
  if (access.aec === 'not_entitled') return { headline: 'Not available to this account', description: 'General chat is still available.', ...accountStatus };
  if (access.aec === 'empty') return { headline: 'AEC index is empty', description: 'The Gateway has no indexed AEC sources yet. This is different from a single search finding no matches.', ...accountStatus };
  if (access.aec === 'unavailable') return { headline: 'AEC index unavailable', description: 'The Gateway could not verify the AEC index. Try again later.', ...accountStatus };
  if (!access.inlineAec) return { headline: 'Inline AEC answers not enabled', description: 'The index is ready, but the Gateway has not enabled inline answers for this session.', ...accountStatus };
  if (permission === 'review') return { headline: 'AI data sharing required', description: 'Review and allow AI data sharing in chat to use inline AEC answers.', ...accountStatus };
  if (permission !== 'accepted') return { headline: 'AI sharing not verified', description: 'The AEC index is ready, but Expert AI could not verify AI data sharing. Try refreshing when connected.', ...accountStatus };
  if (quota?.remaining === 0) {
    return { headline: 'Daily vault searches used', description: 'Your included searches are used up for today. General chat is still available.', ...accountStatus };
  }
  return { headline: 'Inline AEC answers available', description: 'Type /aec followed by a question in Simple Chat or Agent Mode. Answers cite matching AEC sources. If a search finds no matches, you’ll get a general answer instead.', ...accountStatus };
}
