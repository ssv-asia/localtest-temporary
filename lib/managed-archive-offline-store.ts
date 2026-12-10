import * as FileSystem from 'expo-file-system/legacy';
import type { ManagedArchiveFile } from '@/lib/cloud-agent';
import type { ManagedArchive } from '@/lib/cloud-agent';

export interface ManagedArchiveOfflineFile {
  path: string;
  content: string;
  updatedAt?: string;
  pendingSync?: boolean;
}

interface ArchiveIndex {
  format: 1;
  accountKey?: string;
  archive?: ManagedArchive;
  folders: Record<string, ManagedArchiveFile[]>;
  files: Record<string, { updatedAt?: string; pendingSync?: boolean }>;
}

const ROOT = `${FileSystem.documentDirectory ?? ''}expert-ai-archive-cache/`;
const indexMemory = new Map<string, ArchiveIndex>();
const writeQueues = new Map<string, Promise<unknown>>();

function archiveWrite<T>(account: string, archiveId: string, run: () => Promise<T>): Promise<T> {
  const key = archiveKey(account, archiveId);
  const next = (writeQueues.get(key) ?? Promise.resolve()).catch(() => {}).then(run);
  writeQueues.set(key, next);
  const release = () => { if (writeQueues.get(key) === next) writeQueues.delete(key); };
  void next.then(release, release);
  return next;
}

function hash(value: string) {
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    a = Math.imul(a ^ code, 16777619);
    b = Math.imul(b, 33) ^ code;
  }
  return `${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}`;
}

function archiveKey(account: string, archiveId: string) {
  return hash(`${account.toLowerCase()}\n${archiveId}`);
}

function indexPath(key: string) { return `${ROOT}${key}/index.json`; }
function filePath(key: string, path: string) { return `${ROOT}${key}/files/${hash(path)}.txt`; }
function emptyIndex(): ArchiveIndex { return { format: 1, folders: {}, files: {} }; }

async function readIndex(account: string, archiveId: string): Promise<ArchiveIndex> {
  const key = archiveKey(account, archiveId);
  const cached = indexMemory.get(key);
  if (cached) return cached;
  try {
    const path = indexPath(key);
    if (!(await FileSystem.getInfoAsync(path)).exists) return emptyIndex();
    const parsed = JSON.parse(await FileSystem.readAsStringAsync(path)) as ArchiveIndex;
    const latest = indexMemory.get(key);
    if (latest) return latest;
    if (parsed.format !== 1 || !parsed.folders || !parsed.files ||
        (parsed.accountKey != null && parsed.accountKey !== hash(account.toLowerCase()))) return emptyIndex();
    indexMemory.set(key, parsed);
    return parsed;
  } catch { return emptyIndex(); }
}

async function saveIndex(account: string, archiveId: string, index: ArchiveIndex) {
  const key = archiveKey(account, archiveId);
  indexMemory.set(key, index);
  try {
    await FileSystem.makeDirectoryAsync(`${ROOT}${key}/files/`, { intermediates: true });
    await FileSystem.writeAsStringAsync(indexPath(key), JSON.stringify(index));
  } catch { /* Cache failure must not block a live archive read/write. */ }
}

export async function readManagedArchiveFolderCache(account: string, archiveId: string, path: string) {
  const index = await readIndex(account, archiveId);
  const value = index.folders[path] ?? null;
  return value ? [...value] : null;
}

export async function readManagedArchiveMetadataCache(account: string, archiveId: string): Promise<ManagedArchive | null> {
  return (await readIndex(account, archiveId)).archive ?? null;
}

export async function writeManagedArchiveMetadataCache(account: string, archive: ManagedArchive) {
  await archiveWrite(account, archive.id, async () => {
    const index = await readIndex(account, archive.id);
    await saveIndex(account, archive.id, { ...index, accountKey: hash(account.toLowerCase()), archive });
  });
}

export async function listManagedArchiveMetadataCache(account: string): Promise<ManagedArchive[]> {
  const prefix = ROOT;
  try {
    const entries = await FileSystem.readDirectoryAsync(prefix);
    const archives: ManagedArchive[] = [];
    for (const key of entries) {
      try {
        const raw = await FileSystem.readAsStringAsync(indexPath(key));
        const index = JSON.parse(raw) as ArchiveIndex;
        if (index.format === 1 && index.accountKey === hash(account.toLowerCase()) && index.archive) archives.push(index.archive);
      } catch { /* Ignore partial/unreadable cache entries. */ }
    }
    return archives;
  } catch { return []; }
}

export async function writeManagedArchiveFolderCache(account: string, archiveId: string, path: string, files: ManagedArchiveFile[]) {
  await archiveWrite(account, archiveId, async () => {
    const index = await readIndex(account, archiveId);
    await saveIndex(account, archiveId, { ...index, accountKey: hash(account.toLowerCase()), folders: { ...index.folders, [path]: [...files] } });
  });
}

export async function readManagedArchiveFileCache(account: string, archiveId: string, path: string): Promise<ManagedArchiveOfflineFile | null> {
  const index = await readIndex(account, archiveId);
  const metadata = index.files[path];
  if (!metadata) return null;
  try {
    const localPath = filePath(archiveKey(account, archiveId), path);
    if (!(await FileSystem.getInfoAsync(localPath)).exists) return null;
    return { path, content: await FileSystem.readAsStringAsync(localPath), ...metadata };
  } catch { return null; }
}

export async function writeManagedArchiveFileCache(
  account: string,
  archiveId: string,
  file: ManagedArchiveOfflineFile,
) {
  return archiveWrite(account, archiveId, async () => {
    const key = archiveKey(account, archiveId);
    const index = await readIndex(account, archiveId);
    // A slow mirror/readback cannot replace content the user edited offline.
    if (!file.pendingSync && index.files[file.path]?.pendingSync) return false;
    try {
      await FileSystem.makeDirectoryAsync(`${ROOT}${key}/files/`, { intermediates: true });
      await FileSystem.writeAsStringAsync(filePath(key, file.path), file.content);
    } catch { return false; }
    await saveIndex(account, archiveId, {
      ...index,
      accountKey: hash(account.toLowerCase()),
      files: { ...index.files, [file.path]: { updatedAt: file.updatedAt, ...(file.pendingSync ? { pendingSync: true } : {}) } },
    });
    return true;
  });
}

export async function listPendingManagedArchiveFiles(account: string, archiveId: string) {
  const index = await readIndex(account, archiveId);
  const pending: ManagedArchiveOfflineFile[] = [];
  for (const [path, metadata] of Object.entries(index.files)) {
    if (!metadata.pendingSync) continue;
    const file = await readManagedArchiveFileCache(account, archiveId, path);
    if (file) pending.push(file);
  }
  return pending;
}

export async function removePendingManagedArchiveFile(account: string, archiveId: string, path: string, updatedAt?: string, expected?: ManagedArchiveOfflineFile) {
  return archiveWrite(account, archiveId, async () => {
    const index = await readIndex(account, archiveId);
    const current = index.files[path];
    if (!current?.pendingSync) return false;
    if (expected) {
      const draft = await readManagedArchiveFileCache(account, archiveId, path);
      if (draft?.content !== expected.content || draft?.updatedAt !== expected.updatedAt) return false;
    }
    const files = { ...index.files, [path]: { updatedAt: updatedAt ?? current.updatedAt } };
    await saveIndex(account, archiveId, { ...index, accountKey: hash(account.toLowerCase()), files });
    return true;
  });
}
