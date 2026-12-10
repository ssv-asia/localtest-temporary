import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '@/constants/theme';

export type ArchiveOutlineEntry = { path: string; directory: boolean; editable: boolean };
type Colors = { text: string; textSecondary: string; tint: string };
type Branch = { open: boolean; loading: boolean; complete: boolean; entries: ArchiveOutlineEntry[]; problem?: boolean };

export const OUTLINE_PAGE_SIZE = 40;
const MAX_BRANCHES = 12;
const MAX_DEPTH = 8;
const directChild = (path: string, parent: string) => {
  const prefix = parent ? parent + '/' : '';
  if (!path.startsWith(prefix)) return false;
  const name = path.slice(prefix.length);
  return Boolean(name && name !== '.' && name !== '..' && !name.includes('/') && !name.includes('\\'));
};

export function ArchiveOutline({ roots, basePath, colors, loadChildren, openFolder, openFile }: {
  roots: ArchiveOutlineEntry[];
  basePath: string;
  colors: Colors;
  loadChildren: (path: string) => Promise<{ entries: ArchiveOutlineEntry[]; complete: boolean }>;
  openFolder: (path: string) => void;
  openFile: (path: string) => void;
}) {
  const [branches, setBranches] = useState<Record<string, Branch>>({});
  const current = useRef(new Map<string, Branch>());
  const update = (path: string, value: Branch) => {
    current.current.set(path, value);
    setBranches((existing) => ({ ...existing, [path]: value }));
  };
  const expand = (path: string, depth: number) => {
    const saved = current.current.get(path);
    if (saved && !saved.problem) { update(path, { ...saved, open: !saved.open }); return; }
    if (depth >= MAX_DEPTH - 1 || (!saved && current.current.size >= MAX_BRANCHES)) {
      openFolder(path);
      return;
    }
    update(path, { open: true, loading: true, entries: [], complete: false });
    void loadChildren(path).then(({ entries, complete }) => {
      const latest = current.current.get(path);
      if (!latest) return;
      update(path, { ...latest, loading: false, entries: entries.filter(row => directChild(row.path, path)).slice(0, OUTLINE_PAGE_SIZE), complete });
    }).catch(() => {
      const latest = current.current.get(path);
      if (latest) update(path, { ...latest, loading: false, problem: true });
    });
  };
  const renderRows = (entries: ArchiveOutlineEntry[], parent: string, depth = 0) => entries
    .filter(entry => directChild(entry.path, parent)).map(entry => {
      const name = entry.path.split('/').at(-1) ?? '';
      const active = branches[entry.path];
      return <View key={entry.path}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: Math.min(depth, 5) * 12 }}>
          <Pressable accessibilityRole="button"
            accessibilityLabel={entry.directory ? `${active?.open ? 'Collapse' : 'Expand'} folder ${entry.path}` : `Open file ${entry.path}`}
            accessibilityState={entry.directory ? { expanded: Boolean(active?.open), busy: Boolean(active?.loading) } : { disabled: !entry.editable }}
            disabled={!entry.directory && !entry.editable}
            onPress={() => entry.directory ? expand(entry.path, depth) : openFile(entry.path)}
            style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, opacity: entry.directory || entry.editable ? 1 : 0.5 }}>
            {entry.directory ? <Ionicons name={active?.open ? 'chevron-down' : 'chevron-forward'} size={13} color={colors.textSecondary} /> : null}
            <Ionicons name={entry.directory ? 'folder-outline' : 'document-text-outline'} size={17} color={colors.tint} />
            <Text numberOfLines={1} style={{ fontFamily: Fonts.sans, color: colors.text, flex: 1 }}>{name}</Text>
          </Pressable>
          {entry.directory ? <Pressable accessibilityRole="button" accessibilityLabel={`Browse folder ${entry.path}`} onPress={() => openFolder(entry.path)}
            style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="arrow-forward-outline" size={16} color={colors.tint} />
          </Pressable> : null}
        </View>
        {entry.directory && active?.open ? (
          active.loading ? <ActivityIndicator color={colors.tint} style={{ alignSelf: 'flex-start', marginLeft: 24 }} /> :
          active.problem ? <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary, marginLeft: 24 }}>Could not expand this folder. Tap it to retry or browse the folder.</Text> :
          <>{renderRows(active.entries, entry.path, depth + 1)}
            {!active.entries.length ? <Text style={{ color: colors.textSecondary, marginLeft: 24 }}>Empty folder</Text> : null}
            {!active.complete ? <Pressable accessibilityRole="button" onPress={() => openFolder(entry.path)} style={{ minHeight: 44, marginLeft: 24, justifyContent: 'center' }}>
              <Text style={{ color: colors.tint }}>Browse all items in {name}</Text>
            </Pressable> : null}</>
        ) : null}
      </View>;
    });

  return <View accessibilityLabel="Archive outline">{renderRows(roots, basePath)}</View>;
}
