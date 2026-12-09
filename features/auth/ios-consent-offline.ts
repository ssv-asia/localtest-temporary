import * as FileSystem from 'expo-file-system/legacy';
import { decodeConsentReceipt, type ProposedConsentReceipt } from './ios-review-contract-proposal';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const STORE_NAME = 'ios-ai-policy-offline-v1.json';
type Entry = { sid: string; checkedAt: number; policy: ProposedConsentReceipt; pending: boolean };

function path() {
  const directory = FileSystem.documentDirectory;
  return directory ? directory + STORE_NAME : null;
}

export function sameIosConsentPolicy(a: ProposedConsentReceipt, b: ProposedConsentReceipt) {
  return a.policyVersion === b.policyVersion && a.policyUrl === b.policyUrl &&
    JSON.stringify(a.categories) === JSON.stringify(b.categories) &&
    JSON.stringify(a.recipients) === JSON.stringify(b.recipients);
}

let lane: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const result = lane.then(fn);
  lane = result.catch(() => {});
  return result;
}

async function read(sid: string): Promise<Entry | null> {
  const file = path();
  if (!file || !/^[a-f0-9]{32}$/.test(sid)) return null;
  try {
    if (!(await FileSystem.getInfoAsync(file)).exists) return null;
    const raw = await FileSystem.readAsStringAsync(file);
    if (raw.length > 32000) return null;
    const entry = JSON.parse(raw) as Partial<Entry>;
    const now = Date.now();
    if (entry.sid !== sid || typeof entry.pending !== 'boolean' ||
      !Number.isSafeInteger(entry.checkedAt) || entry.checkedAt! > now ||
      entry.checkedAt! < now - MAX_AGE_MS || !entry.policy) return null;
    const policy = decodeConsentReceipt(entry.policy, entry.policy.policyVersion);
    return policy ? { sid, checkedAt: entry.checkedAt!, policy, pending: entry.pending } : null;
  } catch { return null; }
}

async function write(entry: Entry) {
  const file = path();
  if (!file) throw new Error('App storage unavailable.');
  // Stores only a session identifier and the disclosure, never a bearer,
  // prompt, attachments, archive data, or a local permission grant.
  await FileSystem.writeAsStringAsync(file, JSON.stringify(entry));
}

export function getOfflineIosConsent(sid: string) { return serialize(() => read(sid)); }

export function queueOfflineIosConsent(sid: string, shown: ProposedConsentReceipt) {
  return serialize(async () => {
    const entry = await read(sid);
    if (!entry || entry.policy.accepted || !sameIosConsentPolicy(entry.policy, shown)) return false;
    await write({ ...entry, pending: true });
    return true;
  });
}

export function cancelOfflineIosConsent(sid: string, shown: ProposedConsentReceipt) {
  return serialize(async () => {
    const entry = await read(sid);
    if (!entry?.pending || !sameIosConsentPolicy(entry.policy, shown)) return false;
    await write({ ...entry, pending: false });
    return true;
  });
}

export function cacheVerifiedIosConsent(sid: string, receipt: ProposedConsentReceipt) {
  return serialize(() => write({ sid, checkedAt: Date.now(), pending: false,
    policy: { ...receipt, cloudArchiveCheckIn: false } })).catch(() => {});
}

export function reconcileOfflineIosConsent(
  sid: string,
  current: ProposedConsentReceipt,
  confirm: () => Promise<ProposedConsentReceipt>,
  stillCurrent: () => Promise<boolean>,
) {
  return serialize(async () => {
    const entry = await read(sid);
    if (!(await stillCurrent())) return { receipt: current, reviewChanged: false, synced: false };
    const matches = !!entry && sameIosConsentPolicy(entry.policy, current);
    const reviewChanged = !!entry?.pending && !matches;
    const synced = !!entry?.pending && matches && !current.accepted;
    let receipt = current;
    if (synced) {
      receipt = await confirm();
      if (!receipt.accepted || !sameIosConsentPolicy(current, receipt)) throw new Error('Consent receipt changed.');
    }
    if (await stillCurrent()) {
      // Do not retain routes/options not included in the offline disclosure.
      // A read/write failure must not block the normal connected consent flow.
      await write({ sid, checkedAt: Date.now(), pending: false,
        policy: { ...receipt, cloudArchiveCheckIn: false } }).catch(() => {});
    }
    return { receipt, reviewChanged, synced };
  });
}
