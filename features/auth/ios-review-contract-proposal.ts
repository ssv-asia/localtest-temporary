/**
 * Strict wire decoders for the capability-gated iOS review flows. The
 * authoritative Gateway must pass staging checks before advertising support.
 */
export const IOS_AI_SESSION_SCOPE = 'ios-ai-consent-v1';

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  !!value && typeof value === 'object' && !Array.isArray(value) ? value as Json : null;

function boundedString(value: unknown, max: number): value is string {
  return typeof value === 'string' && value === value.trim() && value.length > 0 && value.length <= max &&
    !/[\u0000-\u001f\u007f-\u009f]/u.test(value);
}
function opaque(value: unknown, min: number, max: number): value is string {
  return boundedString(value, max) && value.length >= min && /^[a-zA-Z\d._:-]+$/.test(value);
}

export function decodeReviewCapabilities(json: unknown) {
  const value = record(json);
  if (!value) return null;
  return {
    consentVersion: opaque(value.aiConsentVersion, 1, 80) ? value.aiConsentVersion : null,
    verifiedDeletion: value.supportsVerifiedDeletion === true,
    fullIosConsent: value.supportsFullIosAiConsent === true,
    pairedIosConsent: value.supportsPairedIosAiConsent === true,
    iosSessionUpgrade: value.supportsIosAiSessionUpgrade === true,
    cloudArchiveCheckIn: value.supportsIosCloudArchiveCheckIn === true,
  };
}

export type ProposedConsentReceipt = {
  policyVersion: string; accepted: boolean; categories: string[];
  cloudArchiveCheckIn?: boolean;
  recipients: Array<{ name: string; purpose: string }>; policyUrl: string;
};
export function decodeConsentReceipt(json: unknown, expectedVersion: string): ProposedConsentReceipt | null {
  const value = record(json);
  if (!value || !opaque(expectedVersion, 1, 80) || value.policyVersion !== expectedVersion ||
    typeof value.accepted !== 'boolean' || !Array.isArray(value.categories) ||
    !value.categories.length || value.categories.length > 12 ||
    !value.categories.every((category) => boundedString(category, 120)) ||
    !Array.isArray(value.recipients) || !value.recipients.length || value.recipients.length > 16 ||
    !boundedString(value.policyUrl, 300)) return null;
  const recipients = [];
  for (const item of value.recipients) {
    const recipient = record(item);
    if (!recipient || !boundedString(recipient.name, 100) || !boundedString(recipient.purpose, 300)) return null;
    recipients.push({ name: recipient.name, purpose: recipient.purpose });
  }
  let policyUrl: URL;
  try { policyUrl = new URL(value.policyUrl); } catch { return null; }
  if (policyUrl.protocol !== 'https:' || !['ssv.asia', 'www.ssv.asia'].includes(policyUrl.hostname) ||
    !!policyUrl.username || !!policyUrl.password || !!policyUrl.port) return null;
  return { policyVersion: expectedVersion, accepted: value.accepted,
    categories: value.categories.slice(), recipients, policyUrl: policyUrl.href };
}

export function decodeDeletionStart(httpStatus: number, json: unknown, verifiedCapability: boolean) {
  const value = record(json);
  if (!verifiedCapability || httpStatus !== 202 || !value || value.state !== 'pending' ||
    !opaque(value.operationId, 1, 100) || !opaque(value.statusToken, 16, 512)) return null;
  // The draft permits direct 200 completion, but this client won't interpret
  // any start response as completion until the receipt contract is verified.
  return { state: 'pending' as const, operationId: value.operationId, statusToken: value.statusToken };
}

export function decodeDeletionStatus(httpStatus: number, json: unknown, operationId: string) {
  const value = record(json);
  if (httpStatus !== 200 || !value || !opaque(operationId, 1, 100) || value.operationId !== operationId) return null;
  if (value.state !== 'pending' && value.state !== 'completed' && value.state !== 'needs_attention') return null;
  const state = value.state as 'pending' | 'completed' | 'needs_attention';
  // Only the verified completion receipt can request this optional next step.
  if (state === 'completed' && value.appleRevocation === 'manual_required') {
    return { operationId, state, appleRevocation: 'manual_required' as const };
  }
  return { operationId, state };
}
