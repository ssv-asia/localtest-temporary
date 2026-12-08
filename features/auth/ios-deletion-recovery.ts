import { decodeDeletionStart } from './ios-review-contract-proposal';

export type DeletionAttempt = { owner: string; requestId: string };
export type DeletionReceipt = { owner?: string; operationId: string; statusToken: string };
export const IOS_DELETION_RECEIPT_KEY = 'expert-ai.ios.account-deletion-receipt.v1';
export const IOS_DELETION_ATTEMPT_KEY = 'expert-ai.ios.account-deletion-attempt.v1';
export function deletionOwner(account: string | undefined) {
  return account?.trim().toLowerCase() || undefined;
}
type Reader = { getItemAsync(key: string): Promise<string | null> };
function readJson(raw: string) {
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid deletion record');
  return value as Record<string, unknown>;
}
export function canShowDeletionReceipt(receipt: DeletionReceipt | null, account: string | undefined) {
  const owner = deletionOwner(account);
  return !!receipt && (!owner || receipt.owner === owner);
}
export async function readIosDeletionRecovery(store: Reader, account: string | undefined) {
  const [attemptRaw, receiptRaw] = await Promise.all([
    store.getItemAsync(IOS_DELETION_ATTEMPT_KEY), store.getItemAsync(IOS_DELETION_RECEIPT_KEY),
  ]);
  let unreadable = false;
  let attempt: DeletionAttempt | null = null;
  try {
    if (attemptRaw) {
      const value = readJson(attemptRaw);
      const owner = typeof value.owner === 'string' && value.owner.length <= 254 ? deletionOwner(value.owner) : undefined;
      if (!owner || typeof value.requestId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.requestId)) throw new Error('Invalid deletion attempt');
      attempt = { owner, requestId: value.requestId };
    }
  } catch { unreadable = true; }
  let receipt: DeletionReceipt | null = null;
  try {
    if (receiptRaw) {
      const value = readJson(receiptRaw);
      // Validate the identifier/token shape only; don't seed or trust a cached status.
      const scoped = decodeDeletionStart(202, { ...value, state: 'pending' }, true);
      const owner = typeof value.owner === 'string' && value.owner.length <= 254 ? deletionOwner(value.owner) : undefined;
      if (!scoped || (value.owner !== undefined && !owner)) throw new Error('Invalid deletion receipt');
      receipt = { owner, operationId: scoped.operationId, statusToken: scoped.statusToken };
    }
  } catch { unreadable = true; }
  // Even if a crash left a malformed attempt marker, an independently scoped
  // valid receipt can still be verified read-only. Invalid storage blocks new writes.
  return { receipt: canShowDeletionReceipt(receipt, account) ? receipt : null, attempt, unreadable };
}
