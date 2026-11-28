import { useRef, useEffect, useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { usePathname } from 'expo-router';
import { SquarePen, RefreshCw, Pencil, Trash2, Check, X } from 'lucide-react-native';

import { Fonts } from '@/constants/theme';
import { useChatSessions, usePiClient } from '@expertai/client';
import type { SessionListItem } from '@expertai/client';
import { SessionActivityIndicator } from '@/features/workspace/components/session-activity-indicator';
import { AnimatedListItem } from '@/components/ui/animated-list-item';
import { useThemeStore } from '@/lib/theme-store';
import { agentThemeColors } from '@/features/agent/agent-colors';
import { AGENT_ERROR_CODES } from '@/features/agent/connection-error';
import { getAgentSessionTitles, setAgentSessionTitle } from '@/lib/agent-session-titles';
import { listCachedAgentSessions } from '@/lib/agent-session-cache';
import { useAuthStore } from '@/features/auth/store';

interface ChatSidebarProps {
  onNewSession: () => void;
  onSelectSession: (sessionId: string, filePath: string, cwd: string) => void;
  title?: string;
  routePrefix?: 'chat' | 'agent-chat';
  sessionsOverride?: SessionListItem[];
  selectedSessionIdOverride?: string | null;
  onRenameSession?: (id: string, title: string) => Promise<void>;
  onDeleteSession?: (id: string) => Promise<void>;
  deleteConfirmationText?: string;
  onRefreshSessions?: () => void;
  onClose?: () => void;
}

export function AgentChatSidebar({
  onNewSession,
  onSelectSession,
  title = 'Chat',
  routePrefix = 'chat',
  sessionsOverride,
  selectedSessionIdOverride,
  onRenameSession,
  onDeleteSession,
  deleteConfirmationText,
  onRefreshSessions,
  onClose,
}: ChatSidebarProps) {
  const client = usePiClient();
  const activeServerId = useAuthStore((s) => s.activeServerId);
  useThemeStore((s) => s.settings);
  const themeState = useThemeStore.getState();
  const agentColors = agentThemeColors(themeState.getColors(), themeState.settings.preset);
  const isDark = useThemeStore.getState().settings.preset !== 'light';

  const pathname = usePathname();
  const chatMatch = pathname.match(new RegExp(`^/${routePrefix}/([^/]+)`));
  const selectedSessionId = selectedSessionIdOverride ?? chatMatch?.[1] ?? null;

  const {
    sessions,
    error: sessionsError,
    isLoading,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    refetch,
    isRefetching,
    deleteSession,
  } = useChatSessions();
  const [sessionTitles, setSessionTitles] = useState<Record<string, string>>({});
  const [cachedSessions, setCachedSessions] = useState<Awaited<ReturnType<typeof listCachedAgentSessions>>>([]);

  useEffect(() => {
    let mounted = true;
    void getAgentSessionTitles().then((titles) => { if (mounted) setSessionTitles(titles); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let mounted = true;
    if (activeServerId) void listCachedAgentSessions(activeServerId).then((items) => { if (mounted) setCachedSessions(items); });
    else setCachedSessions([]);
    return () => { mounted = false; };
  }, [activeServerId, sessions.length]);

  const liveIds = new Set(sessions.map((item) => item.id));
  const visibleSessions: SessionListItem[] = sessionsOverride ?? [
    ...cachedSessions.filter((item) => !liveIds.has(item.sessionId)).map((item) => ({
      id: item.sessionId,
      file_path: item.sessionFile,
      cwd: item.cwd,
      created_at: new Date(item.updatedAt).toISOString(),
      last_active: item.updatedAt,
      message_count: item.messages.length,
      version: 1,
      display_name: item.title,
    })),
    ...sessions,
  ];

  const bg = agentColors.background;
  const borderColor = agentColors.border;
  const textPrimary = agentColors.text;
  const textMuted = agentColors.textSecondary;
  const btnBg = agentColors.surfaceRaised;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: bg,
          borderLeftColor: borderColor,
          borderTopColor: borderColor,
          height: '100%',
        },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.headerTitleRow}>
          <Text style={[styles.title, { color: textPrimary }]}>{title}</Text>
          <Pressable
            onPress={() => onRefreshSessions ? onRefreshSessions() : refetch()}
            disabled={!onRefreshSessions && isRefetching}
            style={({ pressed }) => [
              styles.iconButton,
              pressed && { opacity: 0.7 },
            ]}
          >
            {!onRefreshSessions && isRefetching ? (
              <ActivityIndicator size={13} color={textMuted} />
            ) : (
              <RefreshCw size={13} color={textMuted} strokeWidth={1.8} />
            )}
          </Pressable>
          {onClose ? (
            <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close chat history" style={styles.iconButton}>
              <X size={15} color={textMuted} strokeWidth={1.8} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <View style={styles.actions}>
        <Pressable
          onPress={onNewSession}
          style={({ pressed }) => [
            styles.newSessionButton,
            { backgroundColor: btnBg },
            pressed && { opacity: 0.8 },
          ]}
        >
          <SquarePen size={14} color={textPrimary} strokeWidth={1.8} />
          <Text style={[styles.newSessionText, { color: textPrimary }]}>
            New chat
          </Text>
        </Pressable>
      </View>

      <ScrollView
        style={styles.sessionList}
        contentContainerStyle={styles.sessionListContent}
        showsVerticalScrollIndicator={false}
      >
        {!sessionsOverride && isLoading && visibleSessions.length === 0 ? (
          <ActivityIndicator style={{ marginTop: 24 }} />
        ) : visibleSessions.length === 0 && !sessionsOverride && sessionsError ? (
          <View style={styles.emptyState}>
            <Text accessibilityLiveRegion="polite" style={[styles.emptyText, { color: '#dc2626' }]}>{sessionsError}</Text>
            <Pressable onPress={() => refetch()} style={[styles.loadMoreButton, { backgroundColor: btnBg }]}><Text style={[styles.loadMoreText, { color: textPrimary }]}>Retry</Text></Pressable>
          </View>
        ) : visibleSessions.length === 0 ? (
          <Text style={[styles.emptyText, { color: textMuted }]}>
            No chats yet
          </Text>
        ) : (
          <SessionList
            sessions={visibleSessions}
            error={sessionsOverride ? null : sessionsError}
            selectedSessionId={selectedSessionId}
            onSelect={onSelectSession}
            textPrimary={textPrimary}
            textMuted={textMuted}
            borderColor={borderColor}
            isDark={isDark}
            sessionTitles={sessionTitles}
            onRename={async (id, title) => {
              if (onRenameSession) return onRenameSession(id, title);
              await client.api.setSessionName(id, title);
              await setAgentSessionTitle(id, title);
              setSessionTitles((current) => ({ ...current, [id]: title.trim() }));
            }}
            onDelete={async (id) => {
              if (onDeleteSession) return onDeleteSession(id);
              await deleteSession(id);
              await setAgentSessionTitle(id, null);
              setSessionTitles((current) => { const next = { ...current }; delete next[id]; return next; });
              if (id === selectedSessionId) onNewSession();
            }}
            deleteConfirmationText={deleteConfirmationText}
            confirmDelete={!onDeleteSession}
          />
        )}
        {!sessionsOverride && hasNextPage && (
          <Pressable
            onPress={() => fetchNextPage()}
            disabled={isFetchingNextPage}
            style={({ pressed }) => [
              styles.loadMoreButton,
              { backgroundColor: btnBg },
              pressed && { opacity: 0.8 },
            ]}
          >
            {isFetchingNextPage ? (
              <ActivityIndicator size="small" />
            ) : (
              <Text style={[styles.loadMoreText, { color: textMuted }]}>
                Load more
              </Text>
            )}
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}

function SessionList({
  sessions,
  error,
  selectedSessionId,
  onSelect,
  textPrimary,
  textMuted,
  borderColor,
  isDark,
  sessionTitles,
  onRename,
  onDelete,
  deleteConfirmationText,
  confirmDelete,
}: {
  sessions: SessionListItem[];
  error: string | null;
  selectedSessionId: string | null;
  onSelect: (id: string, filePath: string, cwd: string) => void;
  textPrimary: string;
  textMuted: string;
  borderColor: string;
  isDark: boolean;
  sessionTitles: Record<string, string>;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  deleteConfirmationText?: string;
  confirmDelete: boolean;
}) {
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [fadeAnim]);

  return (
    <Animated.View style={{ opacity: fadeAnim }}>
      {error ? <Text accessibilityLiveRegion="polite" style={[styles.emptyText, { color: '#dc2626', paddingHorizontal: 12 }]}>{error}</Text> : null}
      {sessions.map((session) => (
        <AnimatedListItem key={session.id}>
          <SessionItem
            session={session}
            isSelected={session.id === selectedSessionId}
            onSelect={onSelect}
            textPrimary={textPrimary}
            textMuted={textMuted}
            borderColor={borderColor}
            isDark={isDark}
            displayName={sessionTitles[session.id] ?? session.display_name}
            onRename={onRename}
            onDelete={onDelete}
            deleteConfirmationText={deleteConfirmationText}
            confirmDelete={confirmDelete}
          />
        </AnimatedListItem>
      ))}
    </Animated.View>
  );
}

function SessionItem({
  session,
  isSelected,
  onSelect,
  textPrimary,
  textMuted,
  borderColor,
  isDark,
  displayName,
  onRename,
  onDelete,
  deleteConfirmationText,
  confirmDelete,
}: {
  session: SessionListItem;
  isSelected: boolean;
  onSelect: (id: string, filePath: string, cwd: string) => void;
  textPrimary: string;
  textMuted: string;
  borderColor: string;
  isDark: boolean;
  displayName?: string | null;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  deleteConfirmationText?: string;
  confirmDelete: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState(displayName ?? '');
  const title = displayName ?? session.display_name ?? session.id;
  const selectedBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';

  const handleDelete = useCallback(() => {
    const performDelete = async () => {
      setBusy(true);
      try { await onDelete(session.id); }
      catch (error) { Alert.alert('Could not delete chat', `${error instanceof Error ? error.message : 'Please try again.'} [${AGENT_ERROR_CODES.chatDelete}]`); }
      finally { setBusy(false); }
    };
    if (!confirmDelete) { void performDelete(); return; }
    Alert.alert('Delete chat?', deleteConfirmationText ?? 'This removes the chat from the paired computer and this device.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void performDelete(); } },
    ]);
  }, [confirmDelete, deleteConfirmationText, onDelete, session.id]);

  const handleRename = useCallback(async () => {
    if (!draftTitle.trim()) return;
    setBusy(true);
    try {
      await onRename(session.id, draftTitle);
      setRenameOpen(false);
    } catch (error) {
      Alert.alert('Could not rename chat', `${error instanceof Error ? error.message : 'Please try again.'} [${AGENT_ERROR_CODES.chatRename}]`);
    } finally {
      setBusy(false);
    }
  }, [draftTitle, onRename, session.id]);

  return (
    <Pressable
      onPress={() => onSelect(session.id, session.file_path, session.cwd)}
      style={({ pressed }) => [
        styles.sessionItem,
        isSelected && { backgroundColor: selectedBg },
        pressed && { opacity: 0.7 },
      ]}
    >
      <SessionActivityIndicator sessionId={session.id} color={textMuted} />
      <Text
        style={[styles.sessionTitle, { color: textPrimary }]}
        numberOfLines={1}
      >
        {title}
      </Text>
      <Pressable accessibilityLabel={`Rename ${title}`} onPress={(e) => { e.stopPropagation(); setDraftTitle(title); setRenameOpen(true); }} style={styles.actionButton}><Pencil size={13} color={textMuted} /></Pressable>
      <Pressable accessibilityLabel={`Delete ${title}`} onPress={(e) => { e.stopPropagation(); handleDelete(); }} disabled={busy} style={styles.actionButton}>{busy ? <ActivityIndicator size={12} color={textMuted} /> : <Trash2 size={14} color="#dc2626" />}</Pressable>
      <Modal visible={renameOpen} transparent animationType="fade" onRequestClose={() => setRenameOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.renameCard, { backgroundColor: isDark ? '#202020' : '#fff' }]}>
            <View style={styles.renameHeader}><Text style={[styles.renameTitle, { color: textPrimary }]}>Rename chat</Text><Pressable onPress={() => setRenameOpen(false)}><X size={18} color={textMuted} /></Pressable></View>
            <TextInput value={draftTitle} onChangeText={setDraftTitle} autoFocus maxLength={80} placeholder="Chat name" placeholderTextColor={textMuted} style={[styles.renameInput, { color: textPrimary, borderColor }]} returnKeyType="done" onSubmitEditing={() => void handleRename()} />
            <Pressable onPress={() => void handleRename()} disabled={busy || !draftTitle.trim()} style={[styles.saveButton, { backgroundColor: agentThemeColors(useThemeStore.getState().getColors(), useThemeStore.getState().settings.preset).accent, opacity: busy || !draftTitle.trim() ? 0.6 : 1 }]}>{busy ? <ActivityIndicator size="small" color="#fff" /> : <><Check size={15} color="#fff" /><Text style={styles.saveText}>Save name</Text></>}</Pressable>
          </View>
        </View>
      </Modal>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: 'hidden',
  },
  header: {
    paddingLeft: 24,
    paddingRight: 12,
    paddingTop: 12,
    paddingBottom: 4,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    flex: 1,
    fontSize: 14,
    fontFamily: Fonts.sansMedium,
    lineHeight: 21,
  },
  actions: {
    paddingHorizontal: 12,
    paddingTop: 12,
  },
  iconButton: {
    padding: 6,
  },
  newSessionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 32,
    borderRadius: 6,
  },
  newSessionText: {
    fontSize: 14,
    fontFamily: Fonts.sansMedium,
  },
  sessionList: {
    flex: 1,
  },
  sessionListContent: {
    paddingHorizontal: 12,
    paddingTop: 24,
    gap: 4,
  },
  sessionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  sessionTitle: {
    fontSize: 14,
    fontFamily: Fonts.sans,
    flex: 1,
    lineHeight: 25.2,
  },
  actionButton: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  modalOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.55)' },
  renameCard: { width: '100%', maxWidth: 360, padding: 18, borderRadius: 14, gap: 14 },
  renameHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  renameTitle: { fontSize: 17, fontFamily: Fonts.sansSemiBold },
  renameInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, fontFamily: Fonts.sans },
  saveButton: { minHeight: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  saveText: { color: '#fff', fontSize: 13, fontFamily: Fonts.sansSemiBold },
  emptyText: {
    fontSize: 13,
    fontFamily: Fonts.sans,
    textAlign: 'center',
    marginTop: 24,
  },
  emptyState: { alignItems: 'center', gap: 6, paddingHorizontal: 12 },
  loadMoreButton: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 32,
    borderRadius: 6,
    marginTop: 8,
  },
  loadMoreText: {
    fontSize: 13,
    fontFamily: Fonts.sansMedium,
  },
});
