import * as SecureStore from 'expo-secure-store';
import { getActiveToken, getSession } from '@/lib/auth';
import { readManagedArchiveFile, type ManagedArchive } from '@/lib/cloud-agent';
import { resilientFetch } from '@/lib/gateway-client';

const destinationKey = 'expert_ai_daily_note_backup_destinations_v1';
const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-f\d]{20}$/.test(id);
type Destination = { account: string; id: string };
export type DailyBackupDraft = { path: string; markdown: string };
export type ArchiveBackupOutcome = 'verified' | 'conflict' | 'unsupported' | 'denied' | 'unknown' | 'too_large' | 'cancelled';

function canEncodeBackup(text: string): boolean {
  if (text.length > 96_000) return false;
  let bytes = 0;
  for (const char of text) {
    const point = char.codePointAt(0)!;
    if (point >= 0xd800 && point <= 0xdfff) return false;
    bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
    if (bytes > 96_000) return false;
  }
  return true;
}

async function accountSession(expected?: string) {
  const session = await getSession();
  const account = session?.email.trim().toLowerCase() ?? '';
  const token = getActiveToken(session);
  if (!account || !token || (expected && expected !== account)) {
    throw new Error('Sign in or reopen this screen with your current account.');
  }
  return { account, token };
}

async function readDestinations(): Promise<Destination[]> {
  const items: unknown = JSON.parse(await SecureStore.getItemAsync(destinationKey) ?? '[]');
  if (!Array.isArray(items)) return [];
  return items.filter((item): item is Destination => typeof item?.account === 'string' && validId(item?.id)).slice(-5);
}

export async function rememberDailyBackupDestination(account: string, id: string | null) {
  await accountSession(account);
  if (id && !validId(id)) throw new Error('Invalid archive.');
  const others = (await readDestinations()).filter(item => item.account !== account);
  if (id) others.push({ account, id });
  await SecureStore.setItemAsync(destinationKey, JSON.stringify(others.slice(-5)));
}

export async function loadDailyBackupDestinations() {
  const { account, token } = await accountSession();
  const response = await resilientFetch('/v1/archives', { headers: { Authorization: 'Bearer ' + token } });
  if (!response.ok) throw new Error('Could not load your linked archives. Check your account and connection.');
  const body = await response.json();
  const archives: ManagedArchive[] = Array.isArray(body.archives)
    ? body.archives.filter((row: ManagedArchive) => row?.visibility === 'private' && validId(row.id) && typeof row.name === 'string')
    : [];
  const saved = await readDestinations().catch(() => []);
  const remembered = saved.find(item => item.account === account && archives.some(row => row.id === item.id))?.id ?? null;
  return { account, archives, remembered, enabled: body.capabilities?.createOnlyPinnedWrite === true };
}

export async function saveDailyArchiveBackup(input: {
  account: string;
  id: string;
  draft: DailyBackupDraft;
  supported: boolean;
  allowStart?: () => Promise<boolean>;
}): Promise<ArchiveBackupOutcome> {
  const { id, draft } = input;
  if (!input.supported) return 'unsupported';
  if (!input.account || !validId(id) || !/^Daily Notes\/\d{4}-\d{2}-\d{2}\.md$/.test(draft.path)
    || !draft.markdown.trim()) return 'denied';
  if (!canEncodeBackup(draft.markdown)) return 'too_large';
  let token: string;
  try { ({ token } = await accountSession(input.account)); } catch { return 'denied'; }
  if (input.allowStart && !await input.allowStart().catch(() => false)) return 'cancelled';
  try {
    // Deliberately POST, never the legacy PUT. On partial deployment an old
    // Gateway cannot interpret this request as a regular editor write.
    const response = await resilientFetch('/v1/archives/' + id + '/file?' + new URLSearchParams({ path: draft.path }), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: draft.markdown, createOnly: true }),
    }, { singleAttempt: true });
    if (response.status === 409) return 'conflict';
    if (response.status === 404 || response.status === 405 || response.status === 501) return 'unsupported';
    if (response.status >= 400 && response.status < 500) return 'denied';
    if (response.status !== 201) return 'unknown';
    const receipt = await response.json();
    return receipt.ok === true && receipt.verified === true && receipt.createOnly === true && receipt.path === draft.path
      ? 'verified' : 'unknown';
  } catch {
    return 'unknown'; // An interrupted request may already have saved it.
  }
}

export async function verifyDailyArchiveBackup(account: string, id: string, draft: DailyBackupDraft): Promise<boolean> {
  if (!validId(id)) return false;
  const { token } = await accountSession(account);
  const result = await readManagedArchiveFile(token, id, draft.path);
  return !result.truncated && result.content === draft.markdown;
}
