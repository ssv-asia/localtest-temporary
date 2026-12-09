import * as FileSystem from 'expo-file-system/legacy';

const dataPath = () => {
  if (!FileSystem.documentDirectory) throw new Error('Private device storage is unavailable.');
  return FileSystem.documentDirectory + 'expert-ai-archive-sheet-visibility-v1.json';
};

type HiddenByAccount = Record<string, string[]>;
let writes: Promise<unknown> = Promise.resolve();

function scope(account: string) {
  return 'account:' + account.trim().toLowerCase();
}

async function readAll(): Promise<HiddenByAccount> {
  const path = dataPath();
  if (!(await FileSystem.getInfoAsync(path)).exists) return {};
  const data: unknown = JSON.parse(await FileSystem.readAsStringAsync(path));
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid archive visibility preferences.');
  return data as HiddenByAccount;
}

function validKeys(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string' && /^(cloud:[a-f0-9]{20}|local:arc_[a-z0-9_]+)$/i.test(key)) : [];
}

export async function readArchiveSheetHidden(account: string): Promise<string[]> {
  await writes.catch(() => {});
  return account.trim() ? validKeys((await readAll())[scope(account)]) : [];
}

// Presentation only. Never touches the archive catalog, caches, GitHub, or other clients.
export function setArchiveSheetHidden(account: string, key: string, hidden: boolean): Promise<string[]> {
  const change = writes.catch(() => {}).then(async () => {
    if (!account.trim() || !validKeys([key]).length) throw new Error('No valid archive to hide.');
    const settings = await readAll();
    const owner = scope(account);
    const ids = new Set(validKeys(settings[owner]));
    hidden ? ids.add(key) : ids.delete(key);
    const next = [...ids];
    if (next.length) settings[owner] = next;
    else delete settings[owner];
    const path = dataPath();
    await FileSystem.writeAsStringAsync(path, JSON.stringify(settings));
    return next;
  });
  writes = change;
  return change;
}
