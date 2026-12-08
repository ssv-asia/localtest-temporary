import * as SecureStore from 'expo-secure-store';
import { getSession } from '@/lib/auth';
import {
  loadDailyBackupDestinations, saveDailyArchiveBackup, verifyDailyArchiveBackup,
  type DailyBackupDraft,
} from './archive-backup';
import { prepareDailyNoteBackup } from './prepare-daily-note-backup';

export const HISTORY_BACKUP_LIMIT = 12;
const QUIET_MS = 20_000;
const key = 'expert_ai_daily_auto_backup_v1';
const validId = (id: string) => /^[a-f\d]{20}$/.test(id);
const validPath = /^Daily Notes\/(\d{4}-\d{2})-(\d{2})\.md$/;
type Preference = { account: string; id: string; enabledAt: number };
type Note = { id: string; body: string; touched: boolean };
type State = 'attempted' | 'verified' | 'skipped' | 'uncertain';
type Ledger = { account: string; days: Record<string, State> };
type Controls = { stop: boolean };
let queue: Promise<unknown> = Promise.resolve();
let settingsWrites: Promise<unknown> = Promise.resolve();
const pending = new Map<string, ReturnType<typeof setTimeout>>();
const batches = new Map<string, Controls>();
const scope = (account: string, id: string) => JSON.stringify([account, id]);

async function current(account: string): Promise<boolean> {
  return !!account && (await getSession())?.email.trim().toLowerCase() === account;
}

async function allPreferences(): Promise<Preference[]> {
  const raw: unknown = JSON.parse(await SecureStore.getItemAsync(key) ?? '[]');
  if (!Array.isArray(raw)) throw new Error('Invalid backup preference.');
  return raw.filter((x): x is Preference => x && typeof x.account === 'string' && typeof x.id === 'string'
    && validId(x.id) && Number.isFinite(x.enabledAt)).slice(-5);
}

export async function getDailyBackupOptIn(account: string): Promise<Preference | null> {
  await settingsWrites;
  return await current(account) ? (await allPreferences()).find(x => x.account === account) ?? null : null;
}

export async function setDailyBackupOptIn(account: string, id: string | null) {
  const operation = settingsWrites.then(async () => {
    if (!await current(account) || (id !== null && !validId(id))) throw new Error('Reopen backup settings with your current account.');
    const previous = await allPreferences();
    const next = previous.filter(x => x.account !== account);
    if (id) next.push({ account, id, enabledAt: Math.max(Date.now(), (previous.find(x => x.account === account)?.enabledAt ?? 0) + 1) });
    await SecureStore.setItemAsync(key, JSON.stringify(next.slice(-5)));
  });
  settingsWrites = operation.catch(() => {});
  await operation;
}

async function ledger(account: string, id: string, path: string) {
  const date = path.match(validPath);
  if (!date || !validId(id)) throw new Error('Invalid backup target.');
  const storageKey = 'expert_ai_daily_receipt_' + id + '_' + date[1];
  const raw = await SecureStore.getItemAsync(storageKey);
  const value: Ledger = raw ? JSON.parse(raw) : { account, days: {} };
  if (!value || value.account !== account || !value.days || Array.isArray(value.days) || typeof value.days !== 'object') {
    throw new Error('Backup history could not be verified.');
  }
  const day = date[2];
  return {
    existing: value.days[day],
    record: async (state?: State) => {
      if (state) value.days[day] = state;
      else delete value.days[day];
      await SecureStore.setItemAsync(storageKey, JSON.stringify(value));
    },
  };
}

export async function getDailyBackupReceipt(account: string, id: string, path: string): Promise<State | undefined> {
  if (!await current(account)) return undefined;
  return (await ledger(account, id, path)).existing;
}

function serialize<T>(run: () => Promise<T>): Promise<T> {
  const operation = queue.then(run);
  queue = operation.catch(() => {});
  return operation;
}

async function writeOne(account: string, id: string, draft: DailyBackupDraft, permitted: () => Promise<boolean>) {
  if (!await permitted()) return 'stopped' as const;
  const receipt = await ledger(account, id, draft.path);
  if (receipt.existing) return 'skipped' as const;
  // Seal every attempt before transport; a crash cannot resend an uncertain file.
  await receipt.record('attempted');
  const result = await saveDailyArchiveBackup({ account, id, draft, supported: true, allowStart: permitted });
  if (result === 'cancelled' || result === 'unsupported' || result === 'denied') {
    await receipt.record(); // Server/guard did not submit a write.
    return 'stopped' as const;
  }
  if (result === 'verified') {
    await receipt.record('verified');
    return 'verified' as const;
  }
  // For a conflict or an ambiguous receipt, resolve only by an exact read.
  if ((result === 'conflict' || result === 'unknown') && await permitted()
    && await verifyDailyArchiveBackup(account, id, draft).catch(() => false)) {
    await receipt.record('verified');
    return 'verified' as const;
  }
  await receipt.record(result === 'unknown' ? 'uncertain' : 'skipped');
  return result === 'unknown' ? 'uncertain' as const : 'skipped' as const;
}

async function hasPrivateCapability(account: string, id: string): Promise<boolean> {
  const listed = await loadDailyBackupDestinations();
  return listed.account === account && listed.enabled && listed.archives.some(item => item.id === id);
}

/** Called only after a local note write. Nothing here is awaited by the editor. */
export async function queueDailyBackupAfterLocalSave(
  account: string,
  savedAt: number,
  note: Note,
): Promise<void> {
  const optedIn = await getDailyBackupOptIn(account);
  if (!optedIn || savedAt < optedIn.enabledAt || !note.touched) return;
  const draft = prepareDailyNoteBackup(note.id, note.body);
  if (!draft) return;
  const target = scope(account, optedIn.id) + draft.path;
  const previous = pending.get(target);
  if (previous !== undefined) clearTimeout(previous);
  const timer = setTimeout(() => {
    pending.delete(target);
    const stillOptedIn = async () => {
      const currentOptIn = await getDailyBackupOptIn(account);
      return currentOptIn?.id === optedIn.id && currentOptIn.enabledAt === optedIn.enabledAt;
    };
    void serialize(async () => {
      if (pending.has(target) || !await stillOptedIn() || (await ledger(account, optedIn.id, draft.path)).existing) return;
      if (!await hasPrivateCapability(account, optedIn.id)) return;
      await writeOne(account, optedIn.id, draft, async () => !pending.has(target) && await stillOptedIn());
    }).catch(() => {});
  }, QUIET_MS);
  pending.set(target, timer);
}

/** Preview exact date/path copies before asking for bulk approval. No network writes. */
export async function previewHistoricalDailyBackups(account: string, id: string, notes: Note[]) {
  if (!await current(account)) throw new Error('Reopen backup settings with your current account.');
  const drafts: DailyBackupDraft[] = [];
  const seen = new Set<string>();
  for (const note of notes) {
    if (!note.touched) continue;
    const draft = prepareDailyNoteBackup(note.id, note.body);
    if (!draft || seen.has(draft.path) || (await ledger(account, id, draft.path)).existing) continue;
    seen.add(draft.path);
    drafts.push(draft);
    if (drafts.length === HISTORY_BACKUP_LIMIT) break;
  }
  return drafts;
}

export function isHistoricalDailyBackupRunning(account: string, id: string) {
  return batches.has(scope(account, id));
}

export function stopHistoricalDailyBackup(account: string, id: string) {
  const batch = batches.get(scope(account, id));
  if (batch) batch.stop = true;
}

export async function runHistoricalDailyBackup(account: string, id: string, drafts: DailyBackupDraft[]) {
  const target = scope(account, id);
  const result = { verified: 0, skipped: 0, uncertain: 0, stopped: false };
  if (!drafts.length || drafts.length > HISTORY_BACKUP_LIMIT || batches.has(target)) return { ...result, stopped: true };
  const controls: Controls = { stop: false };
  batches.set(target, controls);
  const permitted = async () => !controls.stop && await current(account);
  try {
    await serialize(async () => {
      if (!await permitted() || !await hasPrivateCapability(account, id)) { result.stopped = true; return; }
      for (const draft of drafts) {
        const outcome = await writeOne(account, id, draft, permitted);
        if (outcome === 'stopped') { result.stopped = true; break; }
        result[outcome]++;
      }
    });
  } catch { result.stopped = true; }
  finally { batches.delete(target); }
  return result;
}
