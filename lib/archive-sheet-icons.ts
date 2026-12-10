import * as FileSystem from 'expo-file-system/legacy';

export const archiveIcons = {
  'folder-outline': 'Folder', 'bookmark-outline': 'Bookmark', 'book-outline': 'Book',
  'school-outline': 'Study', 'briefcase-outline': 'Work', 'leaf-outline': 'Nature',
} as const;
export type ArchiveIcon = keyof typeof archiveIcons;
export type ArchiveIcons = Partial<Record<string, ArchiveIcon>>;
let pendingWrite: Promise<unknown> = Promise.resolve();
const accountKey = (account: string) => 'account:' + account.trim().toLowerCase();
const validArchive = (key: string) => /^(cloud:[a-f0-9]{20}|local:arc_[a-z0-9_]+)$/i.test(key);
const validIcon = (value: unknown): value is ArchiveIcon => typeof value === 'string' && Object.prototype.hasOwnProperty.call(archiveIcons, value);
const filePath = () => {
  if (!FileSystem.documentDirectory) throw Error('Private device storage is unavailable.');
  return FileSystem.documentDirectory + 'expert-ai-archive-icons-v1.json';
};
async function readAll(): Promise<Record<string, unknown>> {
  const path = filePath();
  if (!(await FileSystem.getInfoAsync(path)).exists) return {};
  const data = JSON.parse(await FileSystem.readAsStringAsync(path));
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}
function validScope(scope: unknown): ArchiveIcons {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) return {};
  return Object.fromEntries(Object.entries(scope).filter(([key, value]) => validArchive(key) && validIcon(value)));
}
export async function readArchiveIcons(account: string): Promise<ArchiveIcons> {
  if (!account.trim()) return {};
  await pendingWrite.catch(() => {});
  return validScope((await readAll())[accountKey(account)]);
}
export function setArchiveIcon(account: string, key: string, icon: ArchiveIcon | null): Promise<ArchiveIcons> {
  const write = pendingWrite.catch(() => {}).then(async () => {
    if (!account.trim() || !validArchive(key) || (icon !== null && !validIcon(icon))) throw Error('Choose a valid archive icon.');
    const data = await readAll();
    const owner = accountKey(account);
    const next = validScope(data[owner]);
    if (icon === null) delete next[key];
    else next[key] = icon;
    if (Object.keys(next).length) data[owner] = next;
    else delete data[owner];
    await FileSystem.writeAsStringAsync(filePath(), JSON.stringify(data));
    return next;
  });
  pendingWrite = write;
  return write;
}
