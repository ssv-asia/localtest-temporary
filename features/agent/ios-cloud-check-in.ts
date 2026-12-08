import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const DAY_MS = 24 * 60 * 60 * 1000;
const KEY = 'expertai.ios.cloud-check-in.v1';
const MAX_ACCOUNTS = 12;
type CheckInRecord = { account: string; enabled: boolean; lastStartedAt: number };
type Entry = { firstVisit: boolean; emptyConversation: boolean; anyPending: boolean; hasDraft: boolean;
  openedFromWidgetOrResult: boolean; hasArchiveTools: boolean; previousCheckInAt?: number };
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(operation: () => Promise<T>) {
  const result = chain.then(operation);
  chain = result.catch(() => {});
  return result;
}
function normalized(account: string) {
  const key = account.trim().toLowerCase();
  if (!key || key.length > 254) throw new Error('No valid account');
  return key;
}
async function read(): Promise<CheckInRecord[]> {
  const raw = await SecureStore.getItemAsync(KEY);
  if (raw === null) return [];
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value) || value.length > MAX_ACCOUNTS || value.some(item => !item ||
      typeof item.account !== 'string' || item.account !== normalized(item.account) ||
      typeof item.enabled !== 'boolean' || !Number.isSafeInteger(item.lastStartedAt) || item.lastStartedAt < 0)) {
    throw new Error('Invalid Cloud check-in preference');
  }
  const records = value as CheckInRecord[];
  if (new Set(records.map(record => record.account)).size !== records.length) throw new Error('Duplicate Cloud check-in account');
  return records;
}
function save(records: CheckInRecord[]) {
  if (records.length > MAX_ACCOUNTS) throw new Error('Cannot save another automatic Cloud check-in preference');
  return SecureStore.setItemAsync(KEY, JSON.stringify(records));
}
export async function iosCloudCheckInEnabled(account: string): Promise<boolean> {
  return Platform.OS === 'ios' && (await read()).find(item => item.account === normalized(account))?.enabled === true;
}
export function saveIosCloudCheckIn(account: string, enabled: boolean): Promise<void> {
  if (Platform.OS !== 'ios') return Promise.resolve();
  return serial(async () => {
    const key = normalized(account);
    const records = await read();
    const current = records.find(item => item.account === key);
    if (!enabled && !current) return;
    await save([...records.filter(item => item.account !== key), {account:key, enabled, lastStartedAt:current?.lastStartedAt ?? 0}]);
  });
}
export function planIosCloudEntry(entry: Entry, now: number): 'welcome' | 'summary' | null {
  if (entry.anyPending || entry.hasDraft || entry.openedFromWidgetOrResult) return null;
  const due = !entry.previousCheckInAt || now - entry.previousCheckInAt > DAY_MS;
  if (!due) return null;
  if (entry.firstVisit && entry.emptyConversation) return 'welcome';
  return entry.hasArchiveTools ? 'summary' : null;
}
/** Reserve before dispatch; missed response never schedules a second automatic job on this installation. */
export function reserveIosCloudCheckIn(account: string, now: number): Promise<boolean> {
  if (Platform.OS !== 'ios') return Promise.resolve(false);
  return serial(async () => {
    const key = normalized(account);
    const records = await read();
    const saved = records.find(item => item.account === key);
    if (!saved?.enabled || (saved.lastStartedAt && now - saved.lastStartedAt <= DAY_MS)) return false;
    await save(records.map(item => item.account === key ? {...saved, lastStartedAt:now} : item));
    return true;
  });
}
