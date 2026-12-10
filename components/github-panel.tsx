// "Archives" tab of the workspace panel — connect a GitHub repo (your own,
// or any public one shared by URL) and browse it like a notes vault. Opening
// a file hands off to the PARENT (simple-chat.tsx), which loads it straight
// into the chat screen as an editable, AI-editable document — this panel's
// job ends at "here's the file the user picked."
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Alert, Image, Linking, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Fonts } from '@/constants/theme';
import { ArchiveOutline, OUTLINE_PAGE_SIZE } from '@/features/archives/archive-outline';
import {
  GITHUB_CLIENT_ID,
  disconnectGithub,
  getGithubToken,
  pollForToken,
  requestDeviceCode,
  type DeviceCodeResponse,
} from '@/lib/github-auth';
import { checkRepoAccessible, createFolder, deleteFile, deleteFolder, getCachedContents, getCachedFile, getCommit, getFile, listCommits, listContents, listMyRepos, putFile, setCachedFile, type GithubCommit, type GithubEntry, type GithubRepo } from '@/lib/github-client';
import { addArchive, listArchives, parseRepoFullName, removeArchive, type Archive } from '@/lib/archives-store';
import { getSession, getStoredAccountEmail } from '@/lib/auth';
import { deleteManagedArchive, deleteManagedArchiveFile, disconnectGithubArchives, linkGithubArchive, listManagedArchiveFiles, listManagedArchiveCatalog, unlinkSingleManagedGithubArchive, readManagedArchiveFile, renameManagedArchiveFile, writeManagedArchiveFile, type ManagedArchive, type ManagedArchiveFile } from '@/lib/cloud-agent';
import { emitCloudArchivesChanged, subscribeCloudArchivesChanged } from '@/features/agent/cloud-agent-controls';
import { archiveExportPath, saveOwnedArchiveExport } from '@/features/agent/archive-export';
import { readArchiveSheetHidden, setArchiveSheetHidden } from '@/lib/archive-sheet-visibility';
import { archiveIcons, readArchiveIcons, setArchiveIcon, type ArchiveIcon, type ArchiveIcons } from '@/lib/archive-sheet-icons';
import { readManagedArchiveCache, writeManagedArchiveCache } from '@/lib/managed-archive-cache';
import { listManagedArchiveMetadataCache, readManagedArchiveFileCache, readManagedArchiveFolderCache, writeManagedArchiveFileCache, writeManagedArchiveFolderCache, writeManagedArchiveMetadataCache, listPendingManagedArchiveFiles, removePendingManagedArchiveFile } from '@/lib/managed-archive-offline-store';

interface Colors {
  background: string;
  surface: string;
  text: string;
  textSecondary: string;
  textTertiary?: string;
  border: string;
  tint: string;
  onTint: string;
}

type Screen =
  | { name: 'archives' }
  | { name: 'pick-repo' }
  | { name: 'browse'; archive: Archive; path: string }
  | { name: 'history'; archive: Archive }
  | { name: 'managed-browse'; archive: ManagedArchive; path: string }
  | { name: 'managed-file'; archive: ManagedArchive; path: string; content: string; truncated: boolean };

function ArchiveInfo({ title, details, color }: { title: string; details: string; color: string }) {
  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={`About ${title}`}
    onPress={() => Alert.alert(title, details, [{ text: 'Done', style: 'cancel' }], { cancelable: true })}
    style={{ width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
  >
    <Ionicons name="information-circle-outline" size={19} color={color} />
  </Pressable>;
}
function isEditableFile(name: string): boolean {
  return /\.(md|mdx|markdown|txt)$/i.test(name);
}

async function mirrorManagedArchiveOffline(token: string, account: string, archiveId: string) {
  const folders = [''];
  const visited = new Set<string>();
  let downloadedBytes = 0;
  let downloadedFiles = 0;
  while (folders.length && visited.size < 2000) {
    const path = folders.shift()!;
    if (visited.has(path)) continue;
    visited.add(path);
    const entries: ManagedArchiveFile[] = [];
    for (let offset = 0; ; offset += 200) {
      const page = await listManagedArchiveFiles(token, archiveId, offset, 200, path);
      entries.push(...page.files);
      if (page.nextOffset == null) break;
    }
    await writeManagedArchiveFolderCache(account, archiveId, path, entries);
    for (const entry of entries) {
      if (entry.entryType === 'directory') { folders.push(entry.path); continue; }
      if (!isEditableFile(entry.path) || entry.size > 2_000_000 || downloadedFiles >= 5000 || downloadedBytes + entry.size > 250_000_000) continue;
      const cached = await readManagedArchiveFileCache(account, archiveId, entry.path);
      if (cached?.pendingSync || (cached && cached.updatedAt === entry.updatedAt)) continue;
      const file = await readManagedArchiveFile(token, archiveId, entry.path);
      if (!file.truncated && await writeManagedArchiveFileCache(account, archiveId, { path: entry.path, content: file.content, updatedAt: file.fileUpdatedAt })) {
        downloadedFiles += 1;
        downloadedBytes += entry.size;
      }
    }
  }
}

async function mirrorGithubArchiveOffline(fullName: string) {
  const folders = [''];
  const visited = new Set<string>();
  let bytes = 0;
  let count = 0;
  while (folders.length && visited.size < 2000) {
    const path = folders.shift()!;
    if (visited.has(path)) continue;
    visited.add(path);
    const entries = await listContents(fullName, path, true);
    for (const entry of entries) {
      if (entry.type === 'dir') { folders.push(entry.path); continue; }
      if (!isEditableFile(entry.path) || entry.size > 2_000_000 || count >= 5000 || bytes + entry.size > 250_000_000) continue;
      const cached = await getCachedFile(fullName, entry.path);
      if (cached?.sha === entry.sha) continue;
      const file = await getFile(fullName, entry.path);
      await setCachedFile(fullName, file);
      bytes += entry.size;
      count += 1;
    }
  }
}

async function syncPendingGithubArchive(account: string, fullName: string) {
  const archiveId = `github:${fullName.toLowerCase()}`;
  const pending = await listPendingManagedArchiveFiles(account, archiveId);
  let syncedCount = 0;
  for (const file of pending) {
    const result = await putFile(fullName, file.path, file.content, `Update ${file.path} via Expert AI`, file.updatedAt);
    await removePendingManagedArchiveFile(account, archiveId, file.path, result.sha);
    await setCachedFile(fullName, { path: file.path, sha: result.sha, content: file.content, encoding: 'text' });
    syncedCount += 1;
  }
  return syncedCount;
}

/** Publisher-curated public archives worth suggesting to every user — a
 *  one-tap "Join" instead of them needing to know a repo URL at all.
 *  Public suggested archives can be browsed without signing in. */
const SUGGESTED_ARCHIVES: { name: string; description: string; repoFullName: string | null }[] = [
  {
    name: 'github.com/ssv-asia/archive.expert.ai',
    description: 'Public starter archive — browse without sign-up',
    repoFullName: 'ssv-asia/archive.expert.ai',
  },
];

export function GithubPanel({
  colors,
  onOpenFile,
}: {
  colors: Colors;
  /** The user picked a file to open — parent loads it into the chat screen. */
  onOpenFile: (archive: Archive | ManagedArchive, path: string) => void;
}) {
  const router = useRouter();
  const [screen, setScreen] = useState<Screen>({ name: 'archives' });
  const [outlineMode, setOutlineMode] = useState(false);
  const [outlineRevision, setOutlineRevision] = useState(0);
  const outlineToggle = Platform.OS === 'ios' ? <Pressable accessibilityRole="switch" accessibilityLabel="Archive outline" accessibilityState={{ checked: outlineMode }}
    onPress={() => setOutlineMode(value => !value)} style={{ minHeight: 44, alignSelf: 'flex-end', flexDirection: 'row', gap: 6, alignItems: 'center', paddingHorizontal: 8 }}>
    <Ionicons name={outlineMode ? 'albums-outline' : 'list-outline'} size={17} color={colors.tint} />
    <Text style={{ fontFamily: Fonts.sansMedium, color: colors.tint }}>{outlineMode ? 'Show files & folders' : 'Show outline'}</Text>
  </Pressable> : null;
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const [archives, setArchives] = useState<Archive[]>([]);
  const [managedArchives, setManagedArchives] = useState<ManagedArchive[]>([]);
  const [visibility, setVisibility] = useState<{ account: string; keys: string[]; canChange: boolean } | null>(null);
  const visibleAccountRef = useRef<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [iconPreferences, setIconPreferences] = useState<{ account: string; icons: ArchiveIcons } | null>(null);
  const chooseArchiveIcon = (key: string, name: string) => {
    const owner = visibleAccountRef.current;
    if (Platform.OS !== 'ios' || !owner) return;
    const change = async (icon: ArchiveIcon | null) => {
      const actualAccount = (await getSession())?.email ?? await getStoredAccountEmail();
      if (visibleAccountRef.current !== owner || actualAccount !== owner) return;
      try {
        const icons = await setArchiveIcon(owner, key, icon);
        if (visibleAccountRef.current === owner) setIconPreferences({ account: owner, icons });
      } catch {
        if (visibleAccountRef.current === owner) Alert.alert('Could not change archive icon', 'Try again on this device.');
      }
    };
    Alert.alert('Choose an archive icon', name, [
      ...Object.entries(archiveIcons).map(([icon, label]) => ({ text: label, onPress: () => { void change(icon as ArchiveIcon); } })),
      { text: 'Use default', onPress: () => { void change(null); } },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };
  const archiveIcon = (key: string, name: string, defaultIcon: 'cloud-outline' | 'library-outline') => {
    const icon = iconPreferences?.account === visibleAccountRef.current ? iconPreferences?.icons[key] : undefined;
    if (Platform.OS !== 'ios' || !visibleAccountRef.current) return <Ionicons name={defaultIcon} size={18} color={colors.tint} />;
    return <Pressable accessibilityRole="button" accessibilityLabel={'Change icon for ' + name}
      onPress={(event) => { event.stopPropagation(); chooseArchiveIcon(key, name); }}
      style={{ width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon ?? defaultIcon} size={18} color={colors.tint} />
    </Pressable>;
  };
  const [catalogRefreshing, setCatalogRefreshing] = useState(false);
  const [managedViewRefreshing, setManagedViewRefreshing] = useState(false);
  const [visibilityPending, setVisibilityPending] = useState(Platform.OS === 'ios');
  const [visibilityError, setVisibilityError] = useState(false);
  const [catalogScope, setCatalogScope] = useState<{ account: string; token: string; unlinkAvailable: boolean } | null>(null);
  const archiveMutationLock = useRef(false);
  const localCandidates = archives.filter(archive => !managedArchives.some(cloud => cloud.repoFullName?.toLowerCase() === archive.repoFullName.toLowerCase()));
  const hidden = visibility?.keys ?? [];
  const shownCloud = managedArchives.filter(archive => !hidden.includes('cloud:' + archive.id));
  const shownLocal = localCandidates.filter(archive => !hidden.includes('local:' + archive.id));
  const hiddenRows = [...managedArchives.map(archive => ({ key: 'cloud:' + archive.id, kind: 'cloud' as const, archive })),
    ...localCandidates.map(archive => ({ key: 'local:' + archive.id, kind: 'local' as const, archive }))].filter(row => hidden.includes(row.key));
  const [managedArchiveError, setManagedArchiveError] = useState<string | null>(null);
  const [managedFiles, setManagedFiles] = useState<ManagedArchiveFile[]>([]);
  const [managedFilesBusy, setManagedFilesBusy] = useState(false);
  const [managedFilesError, setManagedFilesError] = useState<string | null>(null);
  const [managedFilesNextOffset, setManagedFilesNextOffset] = useState<number | null>(null);
  const [managedFilesTotal, setManagedFilesTotal] = useState(0);
  const [managedFileBusy, setManagedFileBusy] = useState(false);
  const [managedFileError, setManagedFileError] = useState<string | null>(null);
  const managedViewRequestRef = useRef(0);
  const [pendingManagedChanges, setPendingManagedChanges] = useState<string | null>(null);
  const [syncingManagedChanges, setSyncingManagedChanges] = useState(false);
  const pendingManagedSyncLock = useRef(false);
  const managedCatalogRequestRef = useRef(0);
  const browseRequestRef = useRef(0);
  const [deletingManagedArchiveId, setDeletingManagedArchiveId] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);

  const [addUrlOpen, setAddUrlOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [addBusy, setAddBusy] = useState(false);

  const [device, setDevice] = useState<DeviceCodeResponse | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const [myRepos, setMyRepos] = useState<GithubRepo[]>([]);
  const [reposLoading, setReposLoading] = useState(false);

  const [entries, setEntries] = useState<GithubEntry[]>([]);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseRefreshing, setBrowseRefreshing] = useState(false);
  const [commits, setCommits] = useState<GithubCommit[]>([]);
  const [commitsLoading, setCommitsLoading] = useState(false);
  const [selectedCommit, setSelectedCommit] = useState<GithubCommit | null>(null);
  const [newItemType, setNewItemType] = useState<'file' | 'folder' | null>(null);
  const [newItemPath, setNewItemPath] = useState('');
  const [itemBusy, setItemBusy] = useState(false);
  const [renamePath, setRenamePath] = useState<string | null>(null);
  const [renameName, setRenameName] = useState('');

  const refreshManagedView = useCallback(async () => {
    const active = screenRef.current;
    if (active.name !== 'managed-browse' && active.name !== 'managed-file') return;
    // Archive job events can arrive in quick succession (for example, a
    // multi-file write). Only the newest refresh may update the visible view;
    // otherwise a slower earlier response can overwrite a newer file list.
    const requestId = ++managedViewRequestRef.current;
    const isActive = () => {
      const current = screenRef.current;
      return requestId === managedViewRequestRef.current && (current.name === 'managed-browse' || current.name === 'managed-file')
        && current.name === active.name && current.archive.id === active.archive.id && current.path === active.path;
    };
    try {
      const session = await getSession();
      if (!isActive()) return;
      if (!session) throw new Error('You’re offline or signed out. Showing the last available copy.');
      if (active.name === 'managed-browse') {
        const result = await listManagedArchiveFiles(session.token, active.archive.id, 0, 100, active.path);
        const currentSession = await getSession();
        if (currentSession?.token !== session.token || !isActive()) return;
        void writeManagedArchiveFolderCache(session.email, active.archive.id, active.path, result.files).catch(() => {});
        setManagedFiles(result.files);
        setOutlineRevision(value => value + 1);
        setManagedFilesTotal(result.total);
        setManagedFilesNextOffset(result.nextOffset);
        setManagedFilesError(null);
      } else {
        const result = await readManagedArchiveFile(session.token, active.archive.id, active.path);
        const currentSession = await getSession();
        if (currentSession?.token !== session.token || !isActive()) return;
        if (!result.truncated) void writeManagedArchiveFileCache(session.email, active.archive.id, { path: active.path, content: result.content, updatedAt: result.fileUpdatedAt }).catch(() => {});
        const current = screenRef.current;
        if (current.name === 'managed-file') {
          setScreen({ ...current, content: result.content, truncated: result.truncated });
          setManagedFileError(null);
        }
      }
    } catch (error) {
      if (!isActive()) return;
      const message = error instanceof Error ? error.message : 'Could not refresh archive contents. [ARCHIVE-502]';
      if (active.name === 'managed-browse') setManagedFilesError(message);
      else setManagedFileError(message);
    } finally {
      if (isActive() && active.name === 'managed-browse') setManagedFilesBusy(false);
    }
  }, []);

  const manualRefreshManagedView = useCallback(async () => {
    setManagedViewRefreshing(true);
    try { await refreshManagedView(); }
    finally { setManagedViewRefreshing(false); }
  }, [refreshManagedView]);

  const refresh = useCallback(async () => {
    const catalogRequestId = ++managedCatalogRequestRef.current;
    const isCurrent = () => catalogRequestId === managedCatalogRequestRef.current;
    setCatalogScope(null);
    const local = listArchives().then((items) => { if (isCurrent()) setArchives(items); }).catch(() => {});
    const connection = getGithubToken().then((t) => { if (isCurrent()) setConnected(!!t); }).catch(() => {});
    const managed = getSession()
      .then(async (session) => {
        const account = session?.email ?? await getStoredAccountEmail();
        if (Platform.OS === 'ios') {
          if (!isCurrent()) return [];
          if (visibleAccountRef.current !== account) {
            setCatalogScope(null);
            setIconPreferences(null);
            setManagedArchives([]);
            setShowHidden(false);
            setVisibility(null);
            setVisibilityPending(true);
          }
          if (visibleAccountRef.current !== account && account) {
            void readArchiveIcons(account).then(icons => {
              if (visibleAccountRef.current === account) setIconPreferences({ account, icons });
            }).catch(() => {});
          }
          visibleAccountRef.current = account;
          setVisibilityError(false);
          const keys = account ? await readArchiveSheetHidden(account).catch(() => null) : null;
          if (isCurrent()) {
            setVisibility(previous => account && (keys || previous?.account === account)
              ? { account, keys: keys ?? previous?.keys ?? [], canChange: !!session } : null);
            setVisibilityPending(Boolean(account && !keys));
            setVisibilityError(Boolean(account && !keys));
          }
        }
        if (!session) {
          const localArchives = account ? await listManagedArchiveMetadataCache(account) : [];
          if (catalogRequestId === managedCatalogRequestRef.current) { setManagedArchives(localArchives); setManagedArchiveError(null); }
          return localArchives;
        }
        const cached = readManagedArchiveCache(session.email);
        if (catalogRequestId === managedCatalogRequestRef.current && cached) setManagedArchives(cached);
        return listManagedArchiveCatalog(session.token).then(async ({ archives: items, unlinkAvailable }) => {
          if ((await getSession())?.token !== session.token) return null;
          if (isCurrent()) {
            setCatalogScope({ account: session.email, token: session.token, unlinkAvailable });
            writeManagedArchiveCache(session.email, items);
            void Promise.all(items.map((archive) => writeManagedArchiveMetadataCache(session.email, archive)));
          }
          return items;
        });
      })
      .then((items) => {
        if (catalogRequestId !== managedCatalogRequestRef.current || !items) return;
        setManagedArchives(items);
        setManagedArchiveError(null);
      })
      .catch((error) => {
        if (catalogRequestId !== managedCatalogRequestRef.current) return;
        setManagedArchiveError(error instanceof Error ? error.message : 'Could not load your private cloud archives.');
      });
    await Promise.all([local, connection, managed, refreshManagedView()]);
  }, [refreshManagedView]);

  const manualRefreshCatalog = useCallback(async () => {
    setCatalogRefreshing(true);
    try { await refresh(); }
    finally { setCatalogRefreshing(false); }
  }, [refresh]);

  const changeVisibility = async (key: string, hiddenValue: boolean) => {
    const account = visibility?.account;
    if (!account || !visibility?.canChange || (await getSession())?.email !== account) return;
    try {
      const keys = await setArchiveSheetHidden(account, key, hiddenValue);
      setVisibility(previous => previous?.account === account ? { ...previous, keys } : previous);
    } catch {
      Alert.alert('Could not change archive visibility', 'The archive and its files are unchanged.');
    }
  };

  const offerUnlink = (archive: ManagedArchive) => {
    if (!catalogScope?.unlinkAvailable || archiveMutationLock.current || archive.source !== 'github-user') return;
    const owned = catalogScope;
    Alert.alert('Unlink this GitHub archive?', `${archive.name}\n${archive.repoFullName ?? ''}\n\nThis removes Expert AI access across devices. It does not delete anything on GitHub. To hide it only here, choose Hide instead.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Unlink only', style: 'default', onPress: () => {
        if (archiveMutationLock.current) return;
        archiveMutationLock.current = true;
        void (async () => {
          const session = await getSession();
          if (session?.email !== owned.account || session.token !== owned.token) throw new Error('Your account session changed. Refresh first.');
          await unlinkSingleManagedGithubArchive(owned.token, archive);
          const after = await getSession();
          if (after?.email !== owned.account || after.token !== owned.token) return;
          managedCatalogRequestRef.current += 1;
          // Cancel any older catalog render. Keep the repo's existing local row, if any.
          writeManagedArchiveCache(owned.account, managedArchives.filter(item => item.id !== archive.id));
          setManagedArchives(items => items.filter(item => item.id !== archive.id));
          refresh();
          emitCloudArchivesChanged();
        })().catch(() => {
          Alert.alert('Unlink not verified', 'Refresh Archives and review its status before trying again. Nothing was requested for deletion.');
        }).finally(() => { archiveMutationLock.current = false; });
      } },
    ]);
  };

  const confirmDeleteManagedArchive = (archive: ManagedArchive) => {
    if (archive.source === 'github-user' || archiveMutationLock.current) return;
    const scope = catalogScope;
    if (Platform.OS === 'ios' && !scope) return;
    const deleteManaged = (phrase?: string) => {
      if (Platform.OS === 'ios' && phrase?.trim() !== 'DELETE') return;
      if (archiveMutationLock.current) return;
      archiveMutationLock.current = true;
      setDeletingManagedArchiveId(archive.id);
      void (async () => {
        const session = await getSession();
        if (!session || (scope && (session.email !== scope.account || session.token !== scope.token))) throw new Error('Your sign-in changed.');
        await deleteManagedArchive(session.token, archive.id);
        const after = await getSession();
        if (after?.email !== session.email || after.token !== session.token) return;
        managedCatalogRequestRef.current += 1;
        const remaining = managedArchives.filter(item => item.id !== archive.id);
        setManagedArchives(remaining);
        writeManagedArchiveCache(session.email, remaining);
        if ((screenRef.current.name === 'managed-browse' || screenRef.current.name === 'managed-file') && screenRef.current.archive.id === archive.id) setScreen({ name: 'archives' });
        emitCloudArchivesChanged();
        setManagedArchiveError(null);
      })().catch(() => Alert.alert('Deletion not verified', 'Refresh Archives and check its status before trying again.')).finally(() => {
        archiveMutationLock.current = false;
        setDeletingManagedArchiveId(null);
      });
    };
    const detail = `"${archive.name}" and its managed repository, files, and history will be deleted. This cannot be undone.`;
    if (Platform.OS === 'ios') {
      Alert.prompt('Permanently delete archive?', detail + '\n\nType DELETE to continue.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete archive', style: 'destructive', onPress: deleteManaged },
      ], 'plain-text');
    } else {
      Alert.alert('Permanently delete archive?', detail, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete archive', style: 'destructive', onPress: () => deleteManaged() },
      ]);
    }
  };

  const openIosArchiveActions = (archive: ManagedArchive) => {
    const hide = { text: 'Hide from this device', onPress: () => { void changeVisibility('cloud:' + archive.id, true); } };
    const next = archive.source === 'github-user'
      ? catalogScope?.unlinkAvailable ? { text: 'Unlink from Expert AI', onPress: () => offerUnlink(archive) } : null
      : catalogScope ? { text: 'Delete archive...', style: 'destructive' as const, onPress: () => confirmDeleteManagedArchive(archive) } : null;
    Alert.alert(archive.name, 'Hiding only changes this Archive sheet. Your files and Agent access stay as they are.', [
      { text: 'Cancel', style: 'cancel' },
      ...(visibility?.canChange ? [hide] : []),
      ...(next ? [next] : []),
    ]);
  };

  // Case-insensitive on purpose — matches archives-store's own dedupe check,
  // so a suggested archive already joined under a different letter-casing of
  // the same repo doesn't show up as both "already added" AND still "Suggested".
  const unjoinedSuggested = useMemo(
    () => SUGGESTED_ARCHIVES.filter((s) => !archives.some((a) => a.repoFullName.toLowerCase() === s.repoFullName?.toLowerCase())),
    [archives],
  );

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeCloudArchivesChanged(() => {
      if (Platform.OS === 'ios') {
        void listPendingManagedArchiveFiles(session.email, archive.id).then(pending => {
          if (requestId === managedViewRequestRef.current && pending.length) setPendingManagedChanges(archive.id);
        }).catch(() => {});
      } else { void refresh(); return; }
      // Batch adjacent job receipts without delaying explicit pull-to-refresh.
      if (timer == null) timer = setTimeout(() => { timer = undefined; void refresh(); }, 50);
    });
    return () => { unsubscribe(); if (timer != null) clearTimeout(timer); };
  }, [refresh]);

  const loadDir = useCallback(async (archive: Archive, path: string, force = false, syncPending = true) => {
    const requestId = ++browseRequestRef.current;
    let cached: GithubEntry[] | null = null;
    if (!force) {
      cached = await getCachedContents(archive.repoFullName, path);
      if (requestId !== browseRequestRef.current) return;
      if (cached) {
        cached.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
        setEntries(cached);
      }
    }
    if (!force) setBrowseLoading(!cached);
    try {
      const account = await getStoredAccountEmail();
      if (account && syncPending) {
        try {
          const synced = await syncPendingGithubArchive(account, archive.repoFullName);
          if (synced) emitCloudArchivesChanged();
        } catch (syncError) {
          const message = syncError instanceof Error ? syncError.message : String(syncError);
          if (message.includes('(409)') || message.includes('409')) Alert.alert('Archive edit conflict', 'A remote copy changed while this note was edited offline. Your local version is preserved as pending; reopen the note and compare it before retrying. [ARCHIVE-SYNC-409]');
          console.warn('[GitHub archive sync] Pending edit retained:', message);
        }
      }
      // Cache first for instant navigation; then revalidate against GitHub so
      // remote edits become visible without requiring the user to reopen later.
      const contents = await listContents(archive.repoFullName, path, true);
      if (requestId !== browseRequestRef.current) return;
      contents.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
      setEntries(contents);
      setOutlineRevision(value => value + 1);
      if (!path && !force) void mirrorGithubArchiveOffline(archive.repoFullName).catch((error) => console.warn('[GitHub archive cache] Background mirror failed:', error));
    } catch (err) {
      if (requestId === browseRequestRef.current && !cached) Alert.alert('Could not open folder', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      if (requestId === browseRequestRef.current) setBrowseLoading(false);
    }
  }, []);

  useEffect(() => subscribeCloudArchivesChanged(() => {
    const active = screenRef.current;
    if (active.name === 'browse') void loadDir(active.archive, active.path, true, false);
  }), [loadDir]);

  const refreshBrowse = useCallback(async () => {
    if (screen.name !== 'browse') return;
    setBrowseRefreshing(true);
    try { await loadDir(screen.archive, screen.path, true); }
    finally { setBrowseRefreshing(false); }
  }, [loadDir, screen]);

  const loadHistory = useCallback(async (archive: Archive) => {
    setCommitsLoading(true);
    setSelectedCommit(null);
    try {
      setCommits(await listCommits(archive.repoFullName));
    } catch (err) {
      Alert.alert('Could not load commit history', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setCommitsLoading(false);
    }
  }, []);

  const openManagedArchive = useCallback(async (archive: ManagedArchive, path = '') => {
    const requestId = ++managedViewRequestRef.current;
    setScreen({ name: 'managed-browse', archive, path });
    setPendingManagedChanges(null);
    setManagedFiles([]);
    setManagedFilesNextOffset(null);
    setManagedFilesTotal(0);
    setManagedFilesError(null);
    setManagedFilesBusy(true);
    try {
      const session = await getSession();
      const account = session?.email ?? await getStoredAccountEmail();
      const cached = account ? await readManagedArchiveFolderCache(account, archive.id, path) : null;
      if (requestId !== managedViewRequestRef.current) return;
      if (cached) {
        setManagedFiles(cached);
        setManagedFilesTotal(cached.length);
        setManagedFilesBusy(false);
      }
      if (!session) {
        if (!cached) setManagedFilesError('This folder is not available offline yet. Open it once while connected to download it. [ARCHIVE-OFFLINE-003]');
        return;
      }
      if (Platform.OS === 'ios') {
        void listPendingManagedArchiveFiles(session.email, archive.id).then(pending => {
          if (requestId === managedViewRequestRef.current && pending.length) setPendingManagedChanges(archive.id);
        }).catch(() => {});
      } else {
        const pending = await listPendingManagedArchiveFiles(session.email, archive.id);
        for (const file of pending) {
          const synced = await writeManagedArchiveFile(session.token, archive.id, file.path, file.content, file.updatedAt);
          await removePendingManagedArchiveFile(session.email, archive.id, file.path, synced.fileUpdatedAt);
          await writeManagedArchiveFileCache(session.email, archive.id, { path: file.path, content: file.content, updatedAt: synced.fileUpdatedAt });
        }
        if (pending.length) emitCloudArchivesChanged();
      }
      const result = await listManagedArchiveFiles(session.token, archive.id, 0, 100, path);
      if (requestId !== managedViewRequestRef.current || (await getSession())?.token !== session.token || requestId !== managedViewRequestRef.current) return;
      setManagedFiles(result.files);
      setManagedFilesTotal(result.total);
      setManagedFilesNextOffset(result.nextOffset);
      void Promise.all([
        writeManagedArchiveFolderCache(session.email, archive.id, path, result.files),
        writeManagedArchiveMetadataCache(session.email, archive),
      ]).catch(() => {});
      if (Platform.OS !== 'ios' || !path) {
        void mirrorManagedArchiveOffline(session.token, session.email, archive.id).catch(() => {});
      }
    } catch (error) {
      if (requestId !== managedViewRequestRef.current) return;
      setManagedFilesError(error instanceof Error ? error.message : 'Could not list archive files. [ARCHIVE-502]');
    } finally {
      if (requestId === managedViewRequestRef.current) setManagedFilesBusy(false);
    }
  }, []);

  const syncPendingManagedChanges = useCallback(async (archive: ManagedArchive) => {
    if (pendingManagedSyncLock.current) return;
    pendingManagedSyncLock.current = true;
    setSyncingManagedChanges(true);
    try {
      const session = await getSession();
      if (!session) return;
      const pending = await listPendingManagedArchiveFiles(session.email, archive.id);
      for (const file of pending) {
        if ((await getSession())?.token !== session.token) return;
        const synced = await writeManagedArchiveFile(session.token, archive.id, file.path, file.content, file.updatedAt);
        if (!synced.verified || synced.path !== file.path || !synced.fileUpdatedAt) throw Error('Could not verify the saved file. Your local draft was kept.');
        const currentDraft = await readManagedArchiveFileCache(session.email, archive.id, file.path);
        if (!currentDraft?.pendingSync || currentDraft.content !== file.content || currentDraft.updatedAt !== file.updatedAt) {
          throw Error('A newer local draft was kept. Reopen it before syncing again.');
        }
        await removePendingManagedArchiveFile(session.email, archive.id, file.path, synced.fileUpdatedAt);
        await writeManagedArchiveFileCache(session.email, archive.id, { path: file.path, content: file.content, updatedAt: synced.fileUpdatedAt });
      }
      setPendingManagedChanges(current => current === archive.id ? null : current);
      if (pending.length) emitCloudArchivesChanged();
    } catch (error) {
      Alert.alert('Could not sync all archive edits', error instanceof Error ? error.message : 'Unsynced local drafts were kept. Try again.');
      emitCloudArchivesChanged();
    } finally {
      pendingManagedSyncLock.current = false;
      setSyncingManagedChanges(false);
    }
  }, []);

  const loadMoreManagedFiles = useCallback(async () => {
    if (screen.name !== 'managed-browse' || managedFilesNextOffset == null || managedFilesBusy) return;
    const requestId = managedViewRequestRef.current;
    setManagedFilesBusy(true);
    try {
      const session = await getSession();
      if (!session) throw new Error('Sign in again to open your private archive. [ARCHIVE-401]');
      const result = await listManagedArchiveFiles(session.token, screen.archive.id, managedFilesNextOffset, 100, screen.path);
      const current = screenRef.current;
      if (requestId !== managedViewRequestRef.current || current.name !== 'managed-browse' || current.archive.id !== screen.archive.id || current.path !== screen.path) return;
      setManagedFiles((items) => [...items, ...result.files]);
      setManagedFilesNextOffset(result.nextOffset);
      void writeManagedArchiveFolderCache(session.email, screen.archive.id, screen.path, [...managedFiles, ...result.files]);
    } catch (error) {
      if (requestId !== managedViewRequestRef.current) return;
      setManagedFilesError(error instanceof Error ? error.message : 'Could not load the next page. [ARCHIVE-502]');
    } finally {
      if (requestId === managedViewRequestRef.current) setManagedFilesBusy(false);
    }
  }, [screen, managedFilesNextOffset, managedFilesBusy, managedFiles]);

  const openManagedFile = useCallback(async (archive: ManagedArchive, path: string) => {
    managedViewRequestRef.current += 1;
    setManagedFileBusy(true);
    setManagedFileError(null);
    try {
      onOpenFile(archive, path);
    } catch (error) {
      setManagedFileError(error instanceof Error ? error.message : 'Could not read this archive file. [ARCHIVE-502]');
    } finally {
      setManagedFileBusy(false);
    }
  }, [onOpenFile]);

  useEffect(() => {
    if (screen.name === 'browse') loadDir(screen.archive, screen.path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen.name === 'browse' ? screen.archive.id : null, screen.name === 'browse' ? screen.path : null]);

  useEffect(() => {
    if (screen.name === 'history') loadHistory(screen.archive);
  }, [screen.name === 'history' ? screen.archive.id : null, loadHistory]);

  const handleAddByUrl = useCallback(async () => {
    const repoFullName = parseRepoFullName(urlInput);
    if (!repoFullName) {
      Alert.alert('Not a repo', 'Paste a GitHub URL (github.com/owner/repo) or just "owner/repo".');
      return;
    }
    setAddBusy(true);
    try {
      const ok = await checkRepoAccessible(repoFullName);
      if (!ok) {
        Alert.alert('Could not reach this repo', 'It may be private (connect your GitHub account first) or the name may be wrong.');
        return;
      }
      const local = await listArchives();
      if (!local.some((archive) => archive.repoFullName.toLowerCase() === repoFullName.toLowerCase())) {
        await addArchive(repoFullName.split('/')[1], repoFullName);
      }
      setUrlInput('');
      setAddUrlOpen(false);
      refresh();
      const [session, githubToken] = await Promise.all([getSession(), getGithubToken()]);
      if (session && githubToken) {
        try {
          await linkGithubArchive(session.token, githubToken, repoFullName);
          refresh();
        } catch (error) {
          Alert.alert('Added for browsing', `This repo is in your Archive sheet, but Cloud Agent access was not enabled: ${error instanceof Error ? error.message : 'Gateway link failed. [ARCHIVE-502]'}`);
        }
      }
    } catch (err) {
      Alert.alert('Could not add archive', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setAddBusy(false);
    }
  }, [urlInput, refresh]);

  const handleConnect = useCallback(async () => {
    if (!GITHUB_CLIENT_ID) {
      Alert.alert(
        'GitHub isn’t set up yet',
        'This build has no GitHub OAuth App client ID configured (EXPO_PUBLIC_GITHUB_CLIENT_ID). Register one at github.com/settings/developers with Device Flow enabled, then set that env var.',
      );
      return;
    }
    setConnecting(true);
    setConnectError(null);
    try {
      const code = await requestDeviceCode();
      setDevice(code);
      const token = await pollForToken(code);
      if (token) {
        setDevice(null);
        setConnected(true);
        setScreen({ name: 'pick-repo' });
      }
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'GitHub sign-in failed.');
      setDevice(null);
    } finally {
      setConnecting(false);
    }
  }, []);

  const handleDisconnect = useCallback(() => {
    Alert.alert('Disconnect GitHub?', 'This removes your selected repositories from Cloud Agent and disconnects GitHub on this device. The repositories themselves are not deleted.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: async () => {
        try {
          const session = await getSession();
          if (!session) throw new Error('Sign in to Expert AI before removing the Cloud Agent GitHub link. [ARCHIVE-401]');
          await disconnectGithubArchives(session.token);
          await disconnectGithub();
          setConnected(false);
          refresh();
        } catch (error) {
          Alert.alert('Could not disconnect GitHub', error instanceof Error ? error.message : 'Retry the disconnect. [ARCHIVE-502]');
        }
      } },
    ]);
  }, [refresh]);

  const loadMyRepos = useCallback(async () => {
    setReposLoading(true);
    try {
      setMyRepos(await listMyRepos());
    } catch (err) {
      Alert.alert('Could not load repositories', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setReposLoading(false);
    }
  }, []);

  useEffect(() => {
    if (screen.name === 'pick-repo') loadMyRepos();
  }, [screen.name, loadMyRepos]);

  const handlePickRepo = useCallback(async (repo: GithubRepo) => {
    try {
      const local = await listArchives();
      if (!local.some((archive) => archive.repoFullName.toLowerCase() === repo.full_name.toLowerCase())) await addArchive(repo.name, repo.full_name);
      const [session, githubToken] = await Promise.all([getSession(), getGithubToken()]);
      if (!session || !githubToken) throw new Error('Sign in to Expert AI and GitHub to enable Cloud Agent for this repository. [ARCHIVE-401]');
      await linkGithubArchive(session.token, githubToken, repo.full_name);
      setScreen({ name: 'archives' });
      refresh();
    } catch (err) {
      Alert.alert('Repository connection incomplete', err instanceof Error ? err.message : 'The repo may be saved for local browsing; retry to enable Cloud Agent. [ARCHIVE-502]');
      setScreen({ name: 'archives' });
      refresh();
    }
  }, [refresh]);

  const handleEnableCloudForArchive = useCallback(async (archive: Archive) => {
    try {
      const [session, githubToken] = await Promise.all([getSession(), getGithubToken()]);
      if (!session || !githubToken) throw new Error('Connect both your Expert AI and GitHub accounts first. [ARCHIVE-401]');
      await linkGithubArchive(session.token, githubToken, archive.repoFullName);
      refresh();
      Alert.alert('Cloud Agent connected', `${archive.name} is now available to Cloud Agent and in your archive list on this account.`);
    } catch (error) {
      Alert.alert('Could not enable Cloud Agent', error instanceof Error ? error.message : 'Retry the connection. [ARCHIVE-502]');
    }
  }, [refresh]);

  const handleJoinSuggested = useCallback(async (name: string, repoFullName: string) => {
    setAddBusy(true);
    try {
      const ok = await checkRepoAccessible(repoFullName);
      if (!ok) {
        Alert.alert('Not available yet', 'This archive isn’t published yet — check back soon.');
        return;
      }
      await addArchive(name, repoFullName);
      refresh();
    } catch (err) {
      Alert.alert('Could not add archive', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setAddBusy(false);
    }
  }, [refresh]);

  const handleRemoveArchive = useCallback((archive: Archive) => {
    Alert.alert('Remove archive', `Remove "${archive.name}"? The repo itself is untouched.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => { await removeArchive(archive.id); refresh(); } },
    ]);
  }, [refresh]);

  const applyVerifiedManagedWrite = useCallback(async (
    session: { token: string; email: string }, archive: ManagedArchive, folder: string,
    file: ManagedArchiveFile, previous?: string,
  ) => {
    if (Platform.OS !== 'ios' || (await getSession())?.token !== session.token) return;
    const active = screenRef.current;
    if (active.name !== 'managed-browse' || active.archive.id !== archive.id || active.path !== folder) return;
    // Discard any earlier cached/list response while showing the read-back-verified commit.
    ++managedViewRequestRef.current;
    const prefix = folder ? folder + '/' : '';
    if (!file.path.startsWith(prefix)) return;
    const remainder = file.path.slice(prefix.length);
    const firstSeparator = remainder.indexOf('/');
    const visible = firstSeparator < 0 ? file : {
      path: prefix + remainder.slice(0, firstSeparator), size: 0, entryType: 'directory' as const,
    };
    setManagedFiles(rows => {
      const next = [...rows.filter(row => row.path !== visible.path && row.path !== previous), visible];
      return next.sort((a, b) => a.entryType === b.entryType ? a.path.localeCompare(b.path) : a.entryType === 'directory' ? -1 : 1);
    });
    setManagedFilesError(null);
    setManagedFilesBusy(false);
    setOutlineRevision(value => value + 1);
  }, []);

  const handleCreateItem = useCallback(async () => {
    if ((screen.name !== 'browse' && screen.name !== 'managed-browse') || !newItemPath.trim()) return;
    const path = screen.name === 'browse'
      ? (screen.path ? `${screen.path}/${newItemPath.trim()}` : newItemPath.trim())
      : screen.name === 'managed-browse' && screen.path
        ? `${screen.path}/${newItemPath.trim()}`
        : newItemPath.trim();
    setItemBusy(true);
    try {
      if (screen.name === 'managed-browse') {
        if (newItemType === 'folder') throw new Error('Managed archives use folders created automatically when a note is saved. [ARCHIVE-400]');
        const filePath = /\.(md|mdx|markdown|txt)$/i.test(path) ? path : `${path}.md`;
        const session = await getSession();
        if (!session) throw new Error('Sign in again before creating a private archive note. [ARCHIVE-401]');
        const note = '# New note\n';
        if (Platform.OS === 'ios' && screen.archive.source === 'managed') {
          const filename = newItemPath.trim().replace(/\.md$/i, '') + '.md';
          const target = archiveExportPath(screen.path, filename);
          if (!target) throw Error('Use a Markdown note name in this folder. To save in another folder, open it first.');
          const isCurrent = async () => {
            const token = (await getSession())?.token;
            const active = screenRef.current;
            return token === session.token && active.name === 'managed-browse' && active.archive.id === screen.archive.id && active.path === screen.path;
          };
          const outcome = await saveOwnedArchiveExport({ token: session.token, archive: screen.archive, path: target,
            supported: true, isCurrent,
            draft: { title: filename, filename, markdown: note, verifySource: isCurrent } });
          if (outcome === 'cancelled') return;
          if (outcome !== 'verified') {
            if (outcome === 'unverified') emitCloudArchivesChanged();
            throw Error(outcome === 'conflict' ? 'That note already exists. Open it or choose another name.'
              : outcome === 'unverified' ? 'Could not verify the new note. Refresh this folder before trying again.'
              : 'This Gateway does not currently support creating a note in this archive.');
          }
          await applyVerifiedManagedWrite(session, screen.archive, screen.path, { path: target, size: note.length, entryType: 'file' });
        } else {
          const receipt = await writeManagedArchiveFile(session.token, screen.archive.id, filePath, note);
          if (receipt.verified && receipt.path === filePath && receipt.fileUpdatedAt) {
            void writeManagedArchiveFileCache(session.email, screen.archive.id, { path: filePath, content: note, updatedAt: receipt.fileUpdatedAt }).catch(() => {});
            await applyVerifiedManagedWrite(session, screen.archive, screen.path, { path: filePath, size: note.length, entryType: 'file', updatedAt: receipt.fileUpdatedAt });
          }
        }
        emitCloudArchivesChanged();
        setNewItemPath(''); setNewItemType(null);
      } else {
        if (newItemType === 'folder') await createFolder(screen.archive.repoFullName, path, `Create folder ${path} via Expert AI`);
        else await putFile(screen.archive.repoFullName, path.endsWith('.md') || path.endsWith('.txt') ? path : `${path}.md`, '# New note\n', `Create ${path} via Expert AI`);
        setNewItemPath(''); setNewItemType(null); await loadDir(screen.archive, screen.path, true);
      }
    } catch (err) {
      Alert.alert('Could not create item', err instanceof Error ? err.message : 'Sign in with GitHub and confirm you have write access.');
    } finally { setItemBusy(false); }
  }, [applyVerifiedManagedWrite, loadDir, newItemPath, newItemType, screen]);

  const handleDeleteManagedFile = useCallback((archive: ManagedArchive, path: string) => {
    Alert.alert('Delete archive file?', `Delete ${path} from ${archive.name}? This creates a Git history entry and can be restored from repository history.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete file', style: 'destructive', onPress: async () => {
        try {
          const session = await getSession();
          if (!session) throw new Error('Sign in again before deleting a private archive file. [ARCHIVE-401]');
          await deleteManagedArchiveFile(session.token, archive.id, path);
          emitCloudArchivesChanged();
        } catch (error) { Alert.alert('Could not delete file', error instanceof Error ? error.message : 'Refresh the archive and try again. [ARCHIVE-502]'); }
      } },
    ]);
  }, []);

  const handleDeleteEntry = useCallback((entry: GithubEntry) => {
    if (screen.name !== 'browse') return;
    const isFolder = entry.type === 'dir';
    Alert.alert(isFolder ? 'Delete folder?' : 'Delete file?', isFolder
      ? `Delete ${entry.path} and everything inside it? This creates reversible commits in the repository history.`
      : `Delete ${entry.path} from GitHub? This creates a reversible commit in the repository history.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          if (isFolder) await deleteFolder(screen.archive.repoFullName, entry.path, `Delete ${entry.path} via Expert AI`);
          else { const file = await getFile(screen.archive.repoFullName, entry.path); await deleteFile(screen.archive.repoFullName, entry.path, file.sha, `Delete ${entry.path} via Expert AI`); }
          await loadDir(screen.archive, screen.path, true);
        } catch (err) { Alert.alert(isFolder ? 'Could not delete folder' : 'Could not delete file', err instanceof Error ? err.message : 'Sign in with GitHub and confirm write access.'); }
      } },
    ]);
  }, [loadDir, screen]);

  const handleRenameEntry = useCallback(async () => {
    if (screen.name === 'managed-browse' && renamePath && renameName.trim()) {
      const file = managedFiles.find((item) => item.path === renamePath);
      if (!file?.updatedAt) { Alert.alert('Could not rename file', 'The current file version is unavailable. Refresh the archive before renaming. [ARCHIVE-409]'); return; }
      const parentPath = renamePath.includes('/') ? `${renamePath.slice(0, renamePath.lastIndexOf('/') + 1)}` : '';
      const newPath = `${parentPath}${renameName.trim()}`;
      setItemBusy(true);
      try {
        const session = await getSession();
        if (!session) throw new Error('Sign in again before renaming a private archive file. [ARCHIVE-401]');
        const receipt = await renameManagedArchiveFile(session.token, screen.archive.id, renamePath, newPath, file.updatedAt);
        if (receipt.verified && receipt.path === newPath && receipt.fileUpdatedAt) {
          await applyVerifiedManagedWrite(session, screen.archive, screen.path, { ...file, path: newPath, updatedAt: receipt.fileUpdatedAt }, renamePath);
        }
        setRenamePath(null); setRenameName(''); emitCloudArchivesChanged();
      } catch (error) { Alert.alert('Could not rename file', error instanceof Error ? error.message : 'Refresh the archive and try again. [ARCHIVE-502]'); }
      finally { setItemBusy(false); }
      return;
    }
    if (screen.name !== 'browse' || !renamePath || !renameName.trim()) return;
    const nextPath = screen.path ? `${screen.path}/${renameName.trim()}` : renameName.trim();
    setItemBusy(true);
    try {
      const file = await getFile(screen.archive.repoFullName, renamePath);
      await putFile(screen.archive.repoFullName, nextPath, file.content, `Rename ${renamePath} via Expert AI`, undefined);
      await deleteFile(screen.archive.repoFullName, renamePath, file.sha, `Remove old name ${renamePath} via Expert AI`);
      setRenamePath(null); setRenameName(''); await loadDir(screen.archive, screen.path);
    } catch (err) { Alert.alert('Could not rename file', err instanceof Error ? err.message : 'Sign in with GitHub and confirm write access.'); }
    finally { setItemBusy(false); }
  }, [applyVerifiedManagedWrite, loadDir, managedFiles, renameName, renamePath, screen]);

  // --- Archives list (home) ------------------------------------------------
  if (screen.name === 'archives') {
    return (
      <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }} refreshControl={<RefreshControl refreshing={catalogRefreshing} onRefresh={manualRefreshCatalog} tintColor={colors.tint} />}>
        {device ? (
          <View style={{ backgroundColor: colors.background, borderRadius: 12, padding: 16, borderWidth: 1, borderColor: colors.border, gap: 10, alignItems: 'center' }}>
            <Text style={{ fontFamily: Fonts.sans, fontSize: 12, color: colors.textSecondary }}>Enter this code at github.com/login/device</Text>
            <Pressable onPress={() => Clipboard.setStringAsync(device.user_code)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 26, letterSpacing: 4, color: colors.text }}>{device.user_code}</Text>
              <Ionicons name="copy-outline" size={18} color={colors.textSecondary} />
            </Pressable>
            <Pressable onPress={() => Linking.openURL(device.verification_uri)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.tint, borderRadius: 8, paddingVertical: 9, paddingHorizontal: 16 }}>
              <Ionicons name="open-outline" size={16} color={colors.onTint} />
              <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 13, color: colors.onTint }}>Open GitHub to approve</Text>
            </Pressable>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
              <ActivityIndicator size="small" color={colors.textSecondary} />
              <Text style={{ fontFamily: Fonts.sans, fontSize: 12, color: colors.textSecondary }}>Waiting for approval…</Text>
            </View>
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              onPress={connected ? () => setScreen({ name: 'pick-repo' }) : handleConnect}
              disabled={connecting}
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.tint, borderRadius: 10, paddingVertical: 11, opacity: connecting ? 0.6 : 1 }}
            >
              {connecting ? <ActivityIndicator size="small" color={colors.onTint} /> : <Ionicons name="logo-github" size={16} color={colors.onTint} />}
              <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 13, color: colors.onTint }} numberOfLines={1} adjustsFontSizeToFit>
                {Platform.OS === 'ios' ? 'Add my archive' : connected ? 'Add my archive' : 'Connect archive'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setAddUrlOpen((v) => !v)}
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 10, paddingVertical: 11, borderWidth: 1, borderColor: colors.border }}
            >
              <Ionicons name="link-outline" size={16} color={colors.text} />
              <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 13, color: colors.text }} numberOfLines={1}>Join by link</Text>
            </Pressable>
          </View>
        )}

        {connectError ? <Text style={{ fontFamily: Fonts.sans, fontSize: 12, color: '#FF3B30' }}>{connectError}</Text> : null}

        {addUrlOpen ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              value={urlInput}
              onChangeText={setUrlInput}
              placeholder="github.com/owner/repo"
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              style={{ flex: 1, fontFamily: Fonts.sans, fontSize: 13, color: colors.text, backgroundColor: colors.background, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 9, borderWidth: 1, borderColor: colors.border }}
              onSubmitEditing={handleAddByUrl}
            />
            <Pressable
              onPress={handleAddByUrl}
              disabled={addBusy || !urlInput.trim()}
              style={{ paddingHorizontal: 14, justifyContent: 'center', borderRadius: 8, backgroundColor: colors.tint, opacity: urlInput.trim() ? 1 : 0.5 }}
            >
              {addBusy ? <ActivityIndicator size="small" color={colors.onTint} /> : <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 12, color: colors.onTint }}>Add</Text>}
            </Pressable>
          </View>
        ) : null}

        {connected ? (
          <Pressable onPress={handleDisconnect} accessibilityRole="button" style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ fontFamily: Fonts.sansMedium, fontSize: 12, color: colors.textSecondary }}>Disconnect GitHub</Text>
          </Pressable>
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text accessibilityRole="header" style={{ fontFamily: Fonts.sansSemiBold, fontSize: 14, color: colors.text }}>Cloud Archives</Text>
          <ArchiveInfo title="Cloud Archives" color={colors.textSecondary}
            details="Agent can work with these archives. Expert AI can create a private archive without a GitHub sign-in. Hide only changes this sheet. Unlinking your GitHub archive removes Expert AI access without deleting the repository." />
          <View style={{ flex: 1 }} />
        <Pressable onPress={manualRefreshCatalog} disabled={catalogRefreshing} accessibilityRole="button" accessibilityLabel="Refresh archives" style={{ alignSelf: 'flex-end', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {catalogRefreshing ? <ActivityIndicator size="small" color={colors.tint} /> : <Ionicons name="refresh-outline" size={17} color={colors.tint} />}
          <Text style={{ fontFamily: Fonts.sansMedium, color: colors.tint }}>Refresh</Text>
        </Pressable>
        </View>
        {!visibilityPending && managedArchives.length === 0 ? (
          <View style={{ backgroundColor: colors.surface, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: colors.border, gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tint, position: 'relative' }}>
                <Image source={require('@/assets/images/expert-ai-owl-transparent.png')} style={{ width: 40, height: 40 }} resizeMode="contain" accessibilityLabel="Expert AI Agent" />
                <View style={{ position: 'absolute', right: -3, bottom: -3, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border }}><Ionicons name="cloud-outline" size={12} color={colors.tint} /></View>
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 15, color: colors.text }}>Start your first archive</Text>
                <Text style={{ fontFamily: Fonts.sansMedium, fontSize: 11, color: colors.tint }}>Expert AI Agent Cloud · private Markdown storage</Text>
              </View>
            </View>
            <Pressable
              onPress={() => router.push({ pathname: '/agent-chat', params: { runtime: 'cloud', returnTo: 'archive' } })}
              accessibilityRole="button"
              accessibilityLabel="Start your first archive with Expert AI Agent Cloud"
              style={{ minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.tint, paddingHorizontal: 12 }}
            >
              <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 13, color: colors.onTint }}>{managedArchiveError ? 'Open Expert AI Agent Cloud' : 'Start with Expert AI Agent Cloud'}</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/servers?openQr=1')} accessibilityRole="button" accessibilityLabel="Pair a computer with QR code" style={{ alignSelf: 'center', padding: 5 }}>
              <Text style={{ fontFamily: Fonts.sansMedium, fontSize: 12, color: colors.textSecondary }}>Pair a computer with QR</Text>
            </Pressable>
          </View>
        ) : null}
        {visibilityError ? <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary }}>Could not load archive visibility. Refresh to retry.</Text> : null}
        {managedArchiveError ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: Fonts.sans, fontSize: 11, color: colors.textTertiary ?? colors.textSecondary }}>
          Cloud archives could not be refreshed: {managedArchiveError}
        </Text> : null}
        {visibilityPending ? (!visibilityError && !managedArchiveError ? <ActivityIndicator size="small" color={colors.tint} /> : null) : shownCloud.length === 0 ? (
          <Text style={{ fontFamily: Fonts.sans, fontSize: 13, color: colors.textSecondary }}>
            No cloud archives to show.
          </Text>
        ) : shownCloud.map((archive) => (
          <View key={archive.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.background, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border }}>
            {archiveIcon('cloud:' + archive.id, archive.name, 'cloud-outline')}
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 13, color: colors.text }} numberOfLines={1}>{archive.name}</Text>
              <Text style={{ fontFamily: Fonts.sans, fontSize: 11, color: colors.textSecondary }} numberOfLines={1}>{archive.repoFullName || archive.subject || 'Private Expert AI archive'}</Text>
            </View>
            <Pressable onPress={() => void openManagedArchive(archive)} accessibilityRole="button" accessibilityLabel={`Browse files in ${archive.name}`} style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 11, color: colors.text }}>Browse</Text>
            </Pressable>
            <Pressable onPress={() => router.push({ pathname: '/agent-chat', params: { runtime: 'cloud', archiveId: archive.id, returnTo: 'archive' } })} accessibilityRole="button" accessibilityLabel={`Open ${archive.name} in Expert AI Agent Cloud`} style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, backgroundColor: colors.tint }}>
              <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 11, color: colors.onTint }}>Agent</Text>
            </Pressable>
            {Platform.OS === 'ios' && (visibility?.canChange || (catalogScope && (archive.source !== 'github-user' || catalogScope.unlinkAvailable))) ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`Archive options for ${archive.name}`} onPress={() => openIosArchiveActions(archive)} style={{ width: 40, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="ellipsis-horizontal" size={19} color={colors.textSecondary} />
              </Pressable>
            ) : null}
            {Platform.OS !== 'ios' && archive.source !== 'github-user' ? <Pressable onPress={() => confirmDeleteManagedArchive(archive)} disabled={deletingManagedArchiveId === archive.id} accessibilityRole="button" accessibilityLabel={`Delete private archive ${archive.name}`} hitSlop={8} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center', opacity: deletingManagedArchiveId === archive.id ? 0.5 : 1 }}>
              {deletingManagedArchiveId === archive.id ? <ActivityIndicator size="small" color={colors.textSecondary} /> : <Ionicons name="trash-outline" size={17} color={colors.textSecondary} />}
            </Pressable> : null}
          </View>
        ))}

        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
          <Text accessibilityRole="header" style={{ fontFamily: Fonts.sansSemiBold, fontSize: 14, color: colors.text }}>Local Archives</Text>
          <ArchiveInfo title="Local Archives" color={colors.textSecondary}
            details="These repositories are saved for browsing on this device. You can read public files without signing in. GitHub write access is required to commit changes. Open a file to edit it in chat." />
        </View>
        {visibilityPending ? null : shownLocal.length === 0 ? (
          <Text style={{ fontFamily: Fonts.sans, fontSize: 13, color: colors.textSecondary }}>
            No local archives yet.
          </Text>
        ) : (
          shownLocal.map((a) => (
            <Pressable
              key={a.id}
              onPress={() => setScreen({ name: 'browse', archive: a, path: '' })}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.background, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border }}
            >
              {archiveIcon('local:' + a.id, a.name, 'library-outline')}
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 13, color: colors.text }} numberOfLines={1}>{a.name}</Text>
                <Text style={{ fontFamily: Fonts.sans, fontSize: 11, color: colors.textSecondary }} numberOfLines={1}>{a.repoFullName}</Text>
              </View>
              {Platform.OS === 'ios' && visibility?.canChange ? <Pressable accessibilityRole="button" accessibilityLabel={`Hide ${a.name} on this device`} onPress={(event) => { event.stopPropagation(); void changeVisibility('local:' + a.id, true); }} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: colors.textSecondary }}>Hide</Text></Pressable> : null}
              <Pressable onPress={() => handleRemoveArchive(a)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${a.name} from local archives`}>
                <Ionicons name="close" size={16} color={colors.textSecondary} />
              </Pressable>
              {connected ? <Pressable onPress={(event) => { event.stopPropagation(); void handleEnableCloudForArchive(a); }} accessibilityRole="button" accessibilityLabel={`Enable Cloud Agent for ${a.name}`} style={{ paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.tint }}><Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 10, color: colors.onTint }}>Enable Agent</Text></Pressable> : null}
              <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </Pressable>
          ))
        )}
        {!visibilityPending && hiddenRows.length ? (
          <View style={{ gap: 8 }}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showHidden }} onPress={() => setShowHidden(value => !value)} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: colors.textSecondary }}>Hidden archives ({hiddenRows.length})</Text>
            </Pressable>
            {showHidden ? hiddenRows.map(row => (
              <View key={row.key} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Browse hidden archive ${row.archive.name}`} onPress={() => row.kind === 'cloud' ? void openManagedArchive(row.archive) : setScreen({ name: 'browse', archive: row.archive, path: '' })} style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name={row.kind === 'cloud' ? 'cloud-outline' : 'library-outline'} size={16} color={colors.tint} />
                  <Text numberOfLines={1} style={{ flex: 1, color: colors.text }}>{row.archive.name}</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                </Pressable>
                {visibility?.canChange ? <Pressable accessibilityRole="button" accessibilityLabel={`Show ${row.archive.name} on this device`} onPress={() => { void changeVisibility(row.key, false); }} style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={{ color: colors.tint }}>Unhide</Text>
                </Pressable> : null}
                {Platform.OS === 'ios' && row.kind === 'cloud' && row.archive.source === 'github-user' && catalogScope?.unlinkAvailable ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Unlink ${row.archive.name} from Expert AI`}
                    onPress={() => offerUnlink(row.archive)} style={{ minHeight: 44, paddingHorizontal: 4, justifyContent: 'center' }}>
                    <Text style={{ color: colors.text }}>Unlink</Text>
                  </Pressable>
                ) : Platform.OS === 'ios' && row.kind === 'local' ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove local link to ${row.archive.name}`}
                    onPress={() => handleRemoveArchive(row.archive)} style={{ minHeight: 44, paddingHorizontal: 4, justifyContent: 'center' }}>
                    <Text style={{ color: colors.text }}>Remove link</Text>
                  </Pressable>
                ) : null}
              </View>
            )) : null}
          </View>
        ) : null}
        {unjoinedSuggested.length > 0 ? (
          <>
            <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 12, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 8 }}>
              Suggested
            </Text>
            {unjoinedSuggested.map((s) => (
              <View
                key={s.name}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.background, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border, opacity: s.repoFullName ? 1 : 0.6 }}
              >
                <Ionicons name="sparkles-outline" size={18} color={colors.tint} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 13, color: colors.text }}>{s.name}</Text>
                  <Text style={{ fontFamily: Fonts.sans, fontSize: 11, color: colors.textSecondary }}>{s.description}</Text>
                </View>
                {s.repoFullName ? (
                  <Pressable
                    onPress={() => handleJoinSuggested(s.name, s.repoFullName!)}
                    disabled={addBusy}
                    style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.tint }}
                  >
                    <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 12, color: colors.onTint }}>Join</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </>
        ) : null}
      </ScrollView>
    );
  }

  if (screen.name === 'managed-browse') {
    return (
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <Pressable onPress={() => {
            if (!screen.path) { setScreen({ name: 'archives' }); return; }
            const parentPath = screen.path.includes('/') ? screen.path.slice(0, screen.path.lastIndexOf('/')) : '';
            void openManagedArchive(screen.archive, parentPath);
          }} accessibilityRole="button" accessibilityLabel={screen.path ? `Back from folder ${screen.path}` : 'Back to archives'} style={{ padding: 5 }}><Ionicons name="chevron-back" size={18} color={colors.textSecondary} /></Pressable>
          <View style={{ flex: 1 }}><Text numberOfLines={1} style={{ fontFamily: Fonts.sansSemiBold, fontSize: 15, color: colors.text }}>{screen.archive.name}</Text><Text numberOfLines={1} style={{ fontFamily: Fonts.sans, fontSize: 11, color: colors.textSecondary }}>{screen.path || 'Root folder'} · {managedFilesTotal} items</Text></View>
          <Pressable onPress={manualRefreshManagedView} disabled={managedViewRefreshing} accessibilityRole="button" accessibilityLabel="Refresh private archive folder" style={{ minHeight: 44, minWidth: 36, justifyContent: 'center', alignItems: 'center' }}>
            {managedViewRefreshing ? <ActivityIndicator size="small" color={colors.tint} /> : <Ionicons name="refresh-outline" size={17} color={colors.tint} />}
          </Pressable>
          <Pressable onPress={() => { setNewItemType('file'); setNewItemPath(''); }} accessibilityRole="button" accessibilityLabel="Create note in private archive" style={{ padding: 7 }}><Ionicons name="add-circle-outline" size={21} color={colors.tint} /></Pressable>
          <Pressable onPress={() => router.push({ pathname: '/agent-chat', params: { runtime: 'cloud', archiveId: screen.archive.id, returnTo: 'archive' } })} style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.tint }}><Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 11, color: colors.onTint }}>Open agent</Text></Pressable>
        </View>
        {Platform.OS === 'ios' && pendingManagedChanges === screen.archive.id ? (
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: syncingManagedChanges }} disabled={syncingManagedChanges}
            onPress={() => { void syncPendingManagedChanges(screen.archive); }}
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 }}>
            <Text style={{ color: colors.tint, fontFamily: Fonts.sansSemiBold }}>{syncingManagedChanges ? 'Syncing archive edits…' : 'Sync pending archive edits'}</Text>
          </Pressable>
        ) : null}
        {!!managedFilesError && <Text accessibilityLiveRegion="polite" style={{ padding: 12, color: colors.textTertiary ?? colors.textSecondary, fontFamily: Fonts.sans, fontSize: 12 }}>{managedFilesError}</Text>}
        <ScrollView contentContainerStyle={{ padding: 12, gap: 6 }} refreshControl={<RefreshControl refreshing={managedViewRefreshing} onRefresh={manualRefreshManagedView} tintColor={colors.tint} />}>
          {Platform.OS === 'ios' && newItemType === 'file' && screen.archive.source === 'managed' && !screen.path ? (
            <Text style={{ color: colors.textSecondary, fontFamily: Fonts.sans, fontSize: 12 }}>To add a note to a folder, open that folder first. Empty folders aren’t supported here.</Text>
          ) : null}
          {newItemType === 'file' ? <View style={{ flexDirection: 'row', gap: 7, padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 10 }}><TextInput value={newItemPath} onChangeText={setNewItemPath} autoCapitalize="none" placeholder={Platform.OS === 'ios' && screen.archive.source === 'managed' ? 'Note name.md' : screen.path ? 'Note name.md' : 'Folder/name.md'} placeholderTextColor={colors.textTertiary} style={{ flex: 1, color: colors.text, fontFamily: Fonts.sans, fontSize: 12, paddingHorizontal: 8 }} /><Pressable onPress={() => void handleCreateItem()} disabled={itemBusy || !newItemPath.trim()} style={{ paddingHorizontal: 11, justifyContent: 'center', borderRadius: 7, backgroundColor: colors.tint, opacity: newItemPath.trim() ? 1 : 0.5 }}><Text style={{ color: colors.onTint, fontFamily: Fonts.sansSemiBold, fontSize: 11 }}>{itemBusy ? 'Creating…' : 'Create'}</Text></Pressable><Pressable onPress={() => { setNewItemType(null); setNewItemPath(''); }} style={{ justifyContent: 'center', paddingHorizontal: 5 }}><Ionicons name="close" size={17} color={colors.textSecondary} /></Pressable></View> : null}
          {managedFilesBusy && managedFiles.length === 0 ? <ActivityIndicator color={colors.tint} style={{ marginTop: 24 }} /> : null}
          {!managedFilesBusy && !managedFilesError && managedFiles.length === 0 ? <Text style={{ padding: 14, color: colors.textSecondary, fontFamily: Fonts.sans }}>No Markdown or text files yet. Ask Expert AI Agent to create your starter notes.</Text> : null}
          {outlineToggle}
          {outlineMode && Platform.OS === 'ios' ? <ArchiveOutline
            key={`managed:${screen.archive.id}:${screen.path}:${outlineRevision}`} basePath={screen.path} colors={colors}
            roots={managedFiles.map(entry => ({ path: entry.path, directory: entry.entryType === 'directory', editable: true }))}
            loadChildren={async path => {
              const session = await getSession();
              if (!session) throw new Error('Sign in again before loading this folder.');
              const result = await listManagedArchiveFiles(session.token, screen.archive.id, 0, OUTLINE_PAGE_SIZE, path);
              if ((await getSession())?.token !== session.token) throw new Error('Your session changed.');
              return { entries: result.files.map(entry => ({ path: entry.path, directory: entry.entryType === 'directory', editable: true })), complete: result.nextOffset == null };
            }}
            openFolder={path => void openManagedArchive(screen.archive, path)} openFile={path => void openManagedFile(screen.archive, path)}
          /> : managedFiles.map((entry) => {
            const isDirectory = entry.entryType === 'directory';
            const name = entry.path.split('/').pop() || entry.path;
            return <Pressable key={`${entry.entryType || 'file'}:${entry.path}`} onPress={() => isDirectory ? void openManagedArchive(screen.archive, entry.path) : void openManagedFile(screen.archive, entry.path)} accessibilityRole="button" accessibilityLabel={isDirectory ? `Open folder ${name}` : `Open file ${entry.path}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderWidth: 1, borderRadius: 10, borderColor: colors.border, backgroundColor: colors.background }}>
              <Ionicons name={isDirectory ? 'folder-outline' : 'document-text-outline'} size={17} color={colors.tint} />
              <View style={{ flex: 1 }}><Text numberOfLines={1} style={{ fontFamily: Fonts.sansMedium, fontSize: 13, color: colors.text }}>{name}</Text><Text numberOfLines={1} style={{ fontFamily: Fonts.sans, fontSize: 10, color: colors.textSecondary }}>{isDirectory ? 'Folder' : entry.path}</Text></View>
              {isDirectory ? <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} /> : <>
                <Text style={{ fontFamily: Fonts.sans, fontSize: 10, color: colors.textSecondary }}>{Math.max(1, Math.ceil(entry.size / 1024))} KB</Text>
                <Pressable onPress={(event) => { event.stopPropagation(); setRenamePath(entry.path); setRenameName(name); }} accessibilityRole="button" accessibilityLabel={`Rename ${entry.path}`} hitSlop={5}><Ionicons name="pencil-outline" size={15} color={colors.textSecondary} /></Pressable>
                <Pressable onPress={(event) => { event.stopPropagation(); handleDeleteManagedFile(screen.archive, entry.path); }} accessibilityRole="button" accessibilityLabel={`Delete ${entry.path}`} hitSlop={5}><Ionicons name="trash-outline" size={15} color={colors.textSecondary} /></Pressable>
              </>}
            </Pressable>;
          })}
          {screen.name === 'managed-browse' && renamePath ? <View style={{ marginTop: 4, padding: 10, gap: 7, borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.background }}><Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 12, color: colors.text }}>Rename file</Text><TextInput value={renameName} onChangeText={setRenameName} autoCapitalize="none" style={{ color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 7, fontFamily: Fonts.sans, fontSize: 12 }} /><View style={{ flexDirection: 'row', gap: 8 }}><Pressable onPress={() => setRenamePath(null)} style={{ flex: 1, alignItems: 'center', paddingVertical: 7, borderWidth: 1, borderColor: colors.border, borderRadius: 8 }}><Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 11, color: colors.text }}>Cancel</Text></Pressable><Pressable onPress={() => void handleRenameEntry()} disabled={itemBusy || !renameName.trim()} style={{ flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 8, backgroundColor: colors.tint, opacity: renameName.trim() ? 1 : 0.5 }}><Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 11, color: colors.onTint }}>{itemBusy ? 'Saving…' : 'Rename'}</Text></Pressable></View></View> : null}
          {managedFilesNextOffset != null ? <Pressable onPress={() => void loadMoreManagedFiles()} disabled={managedFilesBusy} style={{ minHeight: 42, alignItems: 'center', justifyContent: 'center' }}>{managedFilesBusy ? <ActivityIndicator color={colors.tint} /> : <Text style={{ color: colors.tint, fontFamily: Fonts.sansSemiBold }}>Load more files</Text>}</Pressable> : null}
          {!!managedFileError && <Text accessibilityLiveRegion="polite" style={{ color: colors.textTertiary ?? colors.textSecondary, fontFamily: Fonts.sans, fontSize: 12 }}>{managedFileError}</Text>}
          {managedFileBusy ? <ActivityIndicator color={colors.tint} /> : null}
        </ScrollView>
      </View>
    );
  }

  if (screen.name === 'managed-file') {
    return (
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <Pressable onPress={() => { const parentPath = screen.path.includes('/') ? screen.path.slice(0, screen.path.lastIndexOf('/')) : ''; void openManagedArchive(screen.archive, parentPath); }} accessibilityRole="button" accessibilityLabel={`Back to ${screen.archive.name} files`} style={{ padding: 5 }}><Ionicons name="chevron-back" size={18} color={colors.textSecondary} /></Pressable>
          <View style={{ flex: 1 }}><Text numberOfLines={1} style={{ fontFamily: Fonts.sansSemiBold, fontSize: 14, color: colors.text }}>{screen.path.split('/').pop()}</Text><Text numberOfLines={1} style={{ fontFamily: Fonts.sans, fontSize: 10, color: colors.textSecondary }}>{screen.archive.name} · {screen.path}</Text></View>
          <Pressable onPress={() => router.push({ pathname: '/agent-chat', params: { runtime: 'cloud', archiveId: screen.archive.id, returnTo: 'archive' } })} style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 8, backgroundColor: colors.tint }}><Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 11, color: colors.onTint }}>Ask agent</Text></Pressable>
        </View>
        {screen.truncated ? <Text style={{ padding: 10, color: colors.textSecondary, fontFamily: Fonts.sans, fontSize: 11 }}>Showing the first 240,000 characters. Ask Agent Cloud to search or read a specific section.</Text> : null}
        <ScrollView contentContainerStyle={{ padding: 14 }}><Text selectable style={{ color: colors.text, fontFamily: Fonts.mono ?? Fonts.sans, fontSize: 13, lineHeight: 20 }}>{screen.content}</Text></ScrollView>
      </View>
    );
  }

  // --- Pick one of the signed-in account's repos to save as an archive ----
  if (screen.name === 'pick-repo') {
    return (
      <View style={{ flex: 1 }}>
        <Pressable onPress={() => setScreen({ name: 'archives' })} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 16, paddingTop: 8 }}>
          <Ionicons name="chevron-back" size={16} color={colors.textSecondary} />
          <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 13, color: colors.textSecondary }}>Archives</Text>
        </Pressable>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 8 }}>
          {reposLoading ? <ActivityIndicator color={colors.tint} style={{ marginTop: 20 }} /> : null}
          {myRepos.map((r) => (
            <Pressable
              key={r.id}
              onPress={() => handlePickRepo(r)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.background, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border }}
            >
              <Ionicons name={r.private ? 'lock-closed-outline' : 'book-outline'} size={18} color={colors.tint} />
              <Text style={{ fontFamily: Fonts.sans, fontSize: 13, color: colors.text, flex: 1 }} numberOfLines={1}>{r.full_name}</Text>
              <Ionicons name="add-circle-outline" size={18} color={colors.tint} />
            </Pressable>
          ))}
        </ScrollView>
      </View>
    );
  }

  if (screen.name === 'history') {
    return (
      <View style={{ flex: 1 }}>
        <Pressable onPress={() => setScreen({ name: 'browse', archive: screen.archive, path: '' })} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 16, paddingTop: 8 }}>
          <Ionicons name="chevron-back" size={16} color={colors.textSecondary} />
          <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 13, color: colors.textSecondary }}>Browse files</Text>
        </Pressable>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 8 }}>
          <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 16, color: colors.text }}>Commit history</Text>
          <Text style={{ fontFamily: Fonts.sans, fontSize: 11, color: colors.textSecondary, lineHeight: 16 }}>
            See who changed the archive, when it changed, and the exact file diff. Your account needs repository write access to commit changes.
          </Text>
          {commitsLoading ? <ActivityIndicator color={colors.tint} style={{ marginTop: 16 }} /> : null}
          {commits.map((commit) => (
            <View key={commit.sha} style={{ backgroundColor: colors.background, borderRadius: 10, padding: 11, borderWidth: 1, borderColor: colors.border, gap: 7 }}>
              <Pressable onPress={async () => { try { setSelectedCommit(await getCommit(screen.archive.repoFullName, commit.sha)); } catch (err) { Alert.alert('Could not load diff', err instanceof Error ? err.message : 'Please try again.'); } }}>
                <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 13, color: colors.text }} numberOfLines={2}>{commit.message || 'Untitled commit'}</Text>
                <Text style={{ fontFamily: Fonts.sans, fontSize: 11, color: colors.textSecondary, marginTop: 4 }}>
                  {commit.author?.login ?? 'Unknown author'} · {commit.date ? new Date(commit.date).toLocaleString() : 'Unknown date'} · {commit.sha.slice(0, 7)}
                </Text>
              </Pressable>
              {selectedCommit?.sha === commit.sha ? (
                <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, gap: 6 }}>
                  {selectedCommit.files?.map((file) => (
                    <View key={file.filename} style={{ gap: 3 }}>
                      <Text style={{ fontFamily: Fonts.mono, fontSize: 11, color: colors.text }}>{file.filename}</Text>
                      <Text style={{ fontFamily: Fonts.sans, fontSize: 10, color: colors.textSecondary }}>{file.status} · +{file.additions} / -{file.deletions}</Text>
                      {file.patch ? <Text selectable style={{ fontFamily: Fonts.mono, fontSize: 10, color: colors.textSecondary, lineHeight: 14 }}>{file.patch}</Text> : null}
                    </View>
                  ))}
                  <Pressable onPress={() => Linking.openURL(selectedCommit.html_url)}>
                    <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 11, color: colors.tint }}>Open commit on GitHub</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ))}
          {!commitsLoading && commits.length === 0 ? <Text style={{ fontFamily: Fonts.sans, fontSize: 13, color: colors.textSecondary }}>No commits found.</Text> : null}
        </ScrollView>
      </View>
    );
  }

  // --- Browse an archive's files -------------------------------------------
  const crumbs = screen.path ? screen.path.split('/') : [];
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
        <Pressable onPress={() => setScreen({ name: 'archives' })} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 6 }}>
          <Ionicons name="chevron-back" size={16} color={colors.textSecondary} />
          <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 13, color: colors.textSecondary }}>Archives</Text>
        </Pressable>
        <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 15, color: colors.text }} numberOfLines={1}>
          {screen.archive.name}{crumbs.length ? ` / ${crumbs.join(' / ')}` : ''}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <Pressable onPress={() => setScreen({ name: 'history', archive: screen.archive })} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 }}>
            <Ionicons name="git-branch-outline" size={15} color={colors.text} />
            <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 11, color: colors.text }}>History & diffs</Text>
          </Pressable>
          <Text style={{ flex: 1, alignSelf: 'center', fontFamily: Fonts.sans, fontSize: 10, color: colors.textSecondary }} numberOfLines={1}>Read-only until Commit</Text>
          <Pressable onPress={refreshBrowse} disabled={browseRefreshing} hitSlop={8} accessibilityRole="button" accessibilityLabel="Refresh archive folder">
            {browseRefreshing ? <ActivityIndicator size="small" color={colors.tint} /> : <Ionicons name="refresh-outline" size={17} color={colors.tint} />}
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          {(['file', 'folder'] as const).map((type) => (
            <Pressable key={type} onPress={() => { setNewItemType(type); setNewItemPath(''); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 6 }}>
              <Ionicons name={type === 'file' ? 'document-outline' : 'folder-outline'} size={14} color={colors.tint} />
              <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 11, color: colors.text }}>New {type}</Text>
            </Pressable>
          ))}
        </View>
        {newItemType ? (
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
            <TextInput value={newItemPath} onChangeText={setNewItemPath} placeholder={newItemType === 'file' ? 'filename.md' : 'folder name'} placeholderTextColor={colors.textSecondary} autoCapitalize="none" style={{ flex: 1, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 7, fontFamily: Fonts.sans, fontSize: 12 }} />
            <Pressable disabled={itemBusy || !newItemPath.trim()} onPress={handleCreateItem} style={{ justifyContent: 'center', paddingHorizontal: 10, borderRadius: 8, backgroundColor: colors.tint, opacity: newItemPath.trim() ? 1 : 0.5 }}><Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 11, color: colors.onTint }}>{itemBusy ? '…' : 'Create'}</Text></Pressable>
            <Pressable onPress={() => setNewItemType(null)} style={{ justifyContent: 'center', paddingHorizontal: 8 }}><Text style={{ fontFamily: Fonts.sans, fontSize: 11, color: colors.textSecondary }}>Cancel</Text></Pressable>
          </View>
        ) : null}
      </View>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 6 }}
        refreshControl={<RefreshControl refreshing={browseRefreshing} onRefresh={refreshBrowse} tintColor={colors.tint} />}
      >
        {browseLoading ? <ActivityIndicator color={colors.tint} style={{ marginTop: 20 }} /> : null}
        {screen.path ? (
          <Pressable
            onPress={() => setScreen({ name: 'browse', archive: screen.archive, path: crumbs.slice(0, -1).join('/') })}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}
          >
            <Ionicons name="arrow-up-outline" size={16} color={colors.textSecondary} />
            <Text style={{ fontFamily: Fonts.sans, fontSize: 13, color: colors.textSecondary }}>..</Text>
          </Pressable>
        ) : null}
        {!browseLoading && entries.length === 0 ? (
          <Text style={{ fontFamily: Fonts.sans, fontSize: 13, color: colors.textSecondary, marginTop: 20, textAlign: 'center' }}>This folder is empty.</Text>
        ) : null}
        {outlineToggle}
        {outlineMode && Platform.OS === 'ios' ? <ArchiveOutline
          key={`local:${screen.archive.id}:${screen.path}:${outlineRevision}`} basePath={screen.path} colors={colors}
          roots={entries.map(entry => ({ path: entry.path, directory: entry.type === 'dir', editable: entry.type === 'file' && isEditableFile(entry.name) }))}
          loadChildren={async path => {
            const contents = await listContents(screen.archive.repoFullName, path, true);
            return { entries: contents.slice(0, OUTLINE_PAGE_SIZE).map(entry => ({ path: entry.path, directory: entry.type === 'dir', editable: entry.type === 'file' && isEditableFile(entry.name) })), complete: contents.length <= OUTLINE_PAGE_SIZE };
          }}
          openFolder={path => setScreen({ name: 'browse', archive: screen.archive, path })} openFile={path => onOpenFile(screen.archive, path)}
        /> : entries.map((e) => {
          const editable = e.type === 'file' && isEditableFile(e.name);
          return (
            <Pressable
              key={e.path}
              disabled={e.type === 'file' && !editable}
              onPress={() => (e.type === 'dir' ? setScreen({ name: 'browse', archive: screen.archive, path: e.path }) : onOpenFile(screen.archive, e.path))}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.background, borderRadius: 10, padding: 10, borderWidth: 1, borderColor: colors.border, opacity: e.type === 'file' && !editable ? 0.5 : 1 }}
            >
              <Ionicons name={e.type === 'dir' ? 'folder-outline' : 'document-text-outline'} size={16} color={colors.tint} />
              <Text style={{ fontFamily: Fonts.sans, fontSize: 13, color: colors.text, flex: 1 }} numberOfLines={1}>{e.name}</Text>
              {e.type === 'file' && !editable ? <Text style={{ fontFamily: Fonts.sans, fontSize: 10, color: colors.textSecondary }}>not text</Text> : null}
              {((e.type === 'file' && editable) || e.type === 'dir') ? (
                <View style={{ flexDirection: 'row', gap: 7 }}>
                  {e.type === 'file' ? <Pressable onPress={(event) => { event.stopPropagation(); setRenamePath(e.path); setRenameName(e.name); }} hitSlop={6}><Ionicons name="pencil-outline" size={15} color={colors.textSecondary} /></Pressable> : null}
                  <Pressable onPress={(event) => { event.stopPropagation(); handleDeleteEntry(e); }} hitSlop={6}><Ionicons name="trash-outline" size={15} color={colors.textSecondary} /></Pressable>
                </View>
              ) : null}
            </Pressable>
          );
        })}
        {renamePath ? (
          <View style={{ marginTop: 8, padding: 10, gap: 7, borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.background }}>
            <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 12, color: colors.text }}>Rename file</Text>
            <TextInput value={renameName} onChangeText={setRenameName} autoCapitalize="none" style={{ color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 7, fontFamily: Fonts.sans, fontSize: 12 }} />
            <View style={{ flexDirection: 'row', gap: 8 }}><Pressable onPress={() => setRenamePath(null)} style={{ flex: 1, alignItems: 'center', paddingVertical: 7, borderWidth: 1, borderColor: colors.border, borderRadius: 8 }}><Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 11, color: colors.text }}>Cancel</Text></Pressable><Pressable disabled={itemBusy || !renameName.trim()} onPress={handleRenameEntry} style={{ flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 8, backgroundColor: colors.tint, opacity: renameName.trim() ? 1 : 0.5 }}><Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 11, color: colors.onTint }}>{itemBusy ? 'Saving…' : 'Rename'}</Text></Pressable></View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
