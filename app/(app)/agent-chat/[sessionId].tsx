import React, { useCallback, useEffect, useRef, useState } from 'react';
import { requireVerifiedIosAgentConsent } from '@/features/auth/use-verified-ios-consent';
import {
  Alert,
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AgentKeyboardBackground } from '@/features/agent/components/agent-keyboard-background';
import { IosAgentOwl, useIosAgentOwlComposerVoice } from '@/features/agent/components/ios-agent-owl';
import { useAgentComposerLayout } from '@/hooks/use-agent-keyboard-padding';

import { MessageList } from '@/features/agent/components/message-list';
import { ChatShimmer } from '@/features/agent/components/message-list/chat-shimmer';
import { PromptInput } from '@/features/workspace/components/prompt-input';
import { ExtensionUiDialog } from '@/features/agent/components/extension-ui-dialog';
import { DiffPanelProvider } from '@/features/agent/components/diff-panel/context';
import { MobileDiffSheetProvider } from '@/features/agent/components/message-list/mobile-diff-sheet';
import { useAgentSession, useChatSessions, useConnection, usePiClient } from '@expertai/client';
import type { ImageContent } from '@expertai/client';
import { useChatStore } from '@/features/chat/store';
import { useWorkspaceStore } from '@/features/workspace/store';
import { useThemeStore } from '@/lib/theme-store';
import type { PendingExtensionUiRequest as LegacyPendingUiRequest } from '@/features/agent/extension-ui';
import type { Attachment } from '@/features/workspace/components/prompt-input/constants';
import { agentErrorMessage, AGENT_ERROR_CODES } from '@/features/agent/connection-error';
import { useAuthStore } from '@/features/auth/store';
import type { AgentMessageAction, ChatMessage } from '@/features/agent/types';
import { getCachedAgentSession, saveCachedAgentSession, type CachedAgentSession } from '@/lib/agent-session-cache';
import { appendToDailyNote, localDayKey } from '@/lib/daily-notes';
import { makeDocumentId, saveDocument } from '@/lib/documents-store';
import { getSession } from '@/lib/auth';
import { reportMessage } from '@/lib/gateway-client';
import { speakText, stopSpeaking } from '@/lib/tts';

export default function ChatSessionScreen() {
  const router = useRouter();
  const { sessionId, workspaceId, sessionFile } = useLocalSearchParams<{
    sessionId: string;
    workspaceId?: string;
    sessionFile?: string;
  }>();
  useThemeStore((s) => s.settings);
  const colors = useThemeStore.getState().getColors();
  const isDark = useThemeStore.getState().settings.preset !== 'light';
  const composerVoice = useIosAgentOwlComposerVoice();
  const { rootProps, keyboardPadding } = useAgentComposerLayout();
  const activeServerId = useAuthStore((s) => s.activeServerId);

  const selectSession = useChatStore((s) => s.selectSession);
  const registerSessionWorkspace = useWorkspaceStore((s) => s.registerSessionWorkspace);
  const selectWorkspace = useWorkspaceStore((s) => s.selectWorkspace);
  const rememberedWorkspaceId = useWorkspaceStore((s) =>
    sessionId ? s.getWorkspaceForSession(sessionId) : null,
  );
  const resolvedWorkspaceId = workspaceId ?? rememberedWorkspaceId ?? '__chat__';
  const { invalidate: invalidateChatSessions } = useChatSessions();
  const [alertMessage, setAlertMessage] = React.useState<string | null>(null);
  const [cachedSession, setCachedSession] = useState<CachedAgentSession | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  const session = useAgentSession(sessionId ?? null, {
    workspaceId: resolvedWorkspaceId === '__chat__' ? undefined : resolvedWorkspaceId,
    sessionFile: sessionFile || sessionId || '',
  });

  const client = usePiClient();
  const connection = useConnection();
  const inputBlocked = connection.status === 'reconnecting' || connection.status === 'disconnected';

  useEffect(() => {
    let active = true;
    if (sessionId && activeServerId) {
      void getCachedAgentSession(activeServerId, sessionId).then((cached) => {
        if (active) setCachedSession(cached);
      });
    }
    return () => { active = false; };
  }, [sessionId, activeServerId]);

  useEffect(() => {
    if (!sessionId || !activeServerId || session.messages.length === 0) return;
    const workspace = resolvedWorkspaceId !== '__chat__'
      ? useWorkspaceStore.getState().workspaces.find((item) => item.id === resolvedWorkspaceId)
      : undefined;
    const firstUser = session.messages.find((message) => message.role === 'user')?.text.trim();
    const item: CachedAgentSession = {
      serverId: activeServerId,
      sessionId,
      sessionFile: sessionFile || sessionId,
      workspaceId: resolvedWorkspaceId === '__chat__' ? undefined : resolvedWorkspaceId,
      cwd: workspace?.path ?? '',
      title: firstUser ? firstUser.replace(/\s+/g, ' ').slice(0, 56) : cachedSession?.title ?? 'Agent chat',
      messages: session.messages as any,
      updatedAt: Date.now(),
    };
    setCachedSession(item);
    void saveCachedAgentSession(item);
  }, [sessionId, activeServerId, sessionFile, resolvedWorkspaceId, session.messages, cachedSession?.title]);

  // "Loading forever" guard: if the session hasn't become ready and has no
  // messages after a while, stop showing an endless shimmer and offer a retry.
  // (The backend spawn is ~2.5s normally; 18s means something is actually wrong.)
  const stillLoading = !session.isReady && !session.messages.length && !!sessionId;
  const [slowLoad, setSlowLoad] = useState(false);
  useEffect(() => {
    if (!stillLoading) {
      setSlowLoad(false);
      return;
    }
    const t = setTimeout(() => setSlowLoad(true), 18000);
    return () => clearTimeout(t);
  }, [stillLoading, sessionId]);

  const retryOpen = useCallback(() => {
    if (!sessionId) return;
    setSlowLoad(false);
    client.openSession(sessionId, {
      workspaceId: resolvedWorkspaceId === '__chat__' ? undefined : resolvedWorkspaceId,
      sessionFile: sessionFile || sessionId,
    });
  }, [client, sessionId, resolvedWorkspaceId, sessionFile]);

  useEffect(() => {
    if (!sessionId) return;
    selectSession(sessionId);
    registerSessionWorkspace(sessionId, resolvedWorkspaceId);
    if (resolvedWorkspaceId !== '__chat__') selectWorkspace(resolvedWorkspaceId);
  }, [sessionId, workspaceId, resolvedWorkspaceId, selectSession, registerSessionWorkspace, selectWorkspace]);

  const handleSend = useCallback(
    async (text: string, attachments: Attachment[], options?: { queueBehavior?: 'steer' | 'followUp' }) => {
      if (!sessionId || inputBlocked) return;
      setAlertMessage(null);

      let images: ImageContent[] | undefined;
      const imageAttachments = attachments.filter((a) => a.type === "image" && a.preview);
      if (imageAttachments.length > 0) {
        images = imageAttachments.map((a) => {
          const dataUrl = a.preview!;
          const commaIdx = dataUrl.indexOf(",");
          const meta = dataUrl.slice(0, commaIdx);
          const base64 = dataUrl.slice(commaIdx + 1);
          const mimeMatch = meta.match(/data:([^;]+)/);
          const mimeType = mimeMatch?.[1] ?? "image/png";
          return { type: "image" as const, data: base64, mimeType };
        });
      }

      const isFirst = !session.messages.length;
      const behavior = options?.queueBehavior ?? (session.isStreaming ? 'steer' : undefined);
      const sendFn = behavior === 'steer'
        ? session.steer
        : behavior === 'followUp'
          ? session.followUp
          : session.prompt;

      try {
        await requireVerifiedIosAgentConsent(true);
        await sendFn(text, images ? { images } : undefined);
        if (isFirst) {
          if (timeoutRef.current) clearTimeout(timeoutRef.current);
          timeoutRef.current = setTimeout(() => invalidateChatSessions(), 2000) as any;
        }
      } catch (error) {
        setAlertMessage(agentErrorMessage(error, 'Your message could not be sent.', AGENT_ERROR_CODES.send));
        throw error;
      }
    },
    [sessionId, inputBlocked, session, invalidateChatSessions],
  );

  const handleAbort = useCallback(() => {
    if (!sessionId) return;
    setAlertMessage(null);
    session.abort().catch((error) => {
      setAlertMessage(error instanceof Error ? error.message : 'Failed to abort');
    });
  }, [sessionId, session]);

  const handleMessageAction = useCallback(async (action: AgentMessageAction, message: ChatMessage) => {
    const text = message.text?.trim();
    if (!text) return;
    if (action === 'regenerate') {
      const at = session.messages.findIndex((item) => item.id === message.id);
      const original = session.messages.slice(0, at).reverse().find((item) => item.role === 'user')?.text?.trim();
      if (!original) { Alert.alert('Cannot regenerate', 'The original request is no longer in this chat history.'); return; }
      try { await requireVerifiedIosAgentConsent(true); await session.followUp(`Please regenerate your previous answer to this request with a fresh response:\n\n${original}`); }
      catch (error) { Alert.alert('Could not regenerate', error instanceof Error ? error.message : 'Please retry.'); }
      return;
    }
    if (action === 'save-to-note') {
      try { await appendToDailyNote(localDayKey(), text); Alert.alert('Saved', 'Added to today’s note.'); }
      catch { Alert.alert('Could not save', 'The response could not be added to today’s note.'); }
      return;
    }
    if (action === 'save-to-workspace') {
      const title = text.split('\n')[0]?.replace(/^#+\s*/, '').slice(0, 60) || 'Agent response';
      await saveDocument({ id: makeDocumentId(), title, kind: 'markdown', content: text, conversationId: sessionId ?? 'agent-chat', createdAt: Date.now(), updatedAt: Date.now() });
      Alert.alert('Saved to workspace', 'The response is available in the Documents panel.');
      return;
    }
    if (action === 'read-aloud') {
      if (speakingMessageId === message.id) { stopSpeaking(); setSpeakingMessageId(null); return; }
      stopSpeaking(); setSpeakingMessageId(message.id);
      void speakText(text, () => setSpeakingMessageId((id) => id === message.id ? null : id), () => setSpeakingMessageId((id) => id === message.id ? null : id));
      return;
    }
    if (action === 'schedule-follow-up') {
      const prompt = `Follow up on this Agent Chat response and help me take the next action:\n\n${text.slice(0, 6000)}`;
      router.push({ pathname: '/simple-chat', params: { agentSchedulePrompt: prompt } });
      return;
    }
    if (action === 'report') {
      const reasons = ['Offensive or harmful content', 'Factually incorrect', 'Inappropriate for my request', 'Other'];
      Alert.alert('Report this response', 'Choose the main issue.', [
        ...reasons.map((reason) => ({ text: reason, onPress: () => { void getSession().then((auth) => auth?.token ? reportMessage(auth.token, text, reason) : undefined).then(() => Alert.alert('Thank you', 'Your report was submitted for review.')); } })),
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  }, [session, sessionId, router, speakingMessageId]);

  const clearAlert = useCallback(() => setAlertMessage(null), []);

  const editorBg = colors.background;
  const displayedMessages = session.messages.length > 0 ? session.messages : cachedSession?.messages ?? [];
  const hasMessages = displayedMessages.length > 0;

  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      stopSpeaking();
    };
  }, []);

  return (
    <DiffPanelProvider messages={session.messages as any[]}>
    <MobileDiffSheetProvider>
    <Animated.View
      {...rootProps}
      style={[styles.container, { backgroundColor: colors.background, paddingBottom: keyboardPadding }]}
    >
      <View style={[styles.editorColumn, { backgroundColor: editorBg }]}>
        {inputBlocked && (
          <View style={[styles.connectionNotice, { backgroundColor: colors.errorBackground, borderColor: colors.border }]}>
            <Text style={[styles.connectionText, { color: colors.errorColor }]}>Connection to your computer was interrupted. Reconnecting…</Text>
            <Pressable onPress={retryOpen} accessibilityRole="button" accessibilityLabel="Retry agent connection"><Text style={[styles.connectionText, { color: colors.accent }]}>Retry</Text></Pressable>
          </View>
        )}
        <IosAgentOwl composerVoice={composerVoice} surface="agent-computer" busy={session.isStreaming} foregroundColor={colors.textSecondary}
          blocked={!!session.pendingExtensionUiRequest}>
        {hasMessages && sessionId ? (
          <MessageList dismissKeyboardOnBackgroundTap key={sessionId} sessionId={sessionId} messagesOverride={session.messages.length > 0 ? undefined : displayedMessages as any} onMessageAction={(action, message) => { void handleMessageAction(action, message); }} />
        ) : slowLoad ? (
          <View style={styles.emptyCenter}>
            <Text style={[styles.slowTitle, { color: isDark ? '#fefdfd' : colors.text }]}>
              Still connecting…
            </Text>
            <Text style={[styles.slowBody, { color: isDark ? '#cdc8c5' : colors.textSecondary }]}>
              This is taking longer than usual. Make sure Expert AI Agent is running on your
              computer and you&apos;re on the same Wi‑Fi.
            </Text>
            <Pressable
              onPress={retryOpen}
              style={({ pressed }) => [
                styles.retryBtn,
                { backgroundColor: isDark ? '#fefdfd' : '#1a1a1a' },
                pressed && { opacity: 0.75 },
              ]}
            >
              <Text style={[styles.retryBtnText, { color: isDark ? '#1a1a1a' : '#fff' }]}>
                Try again
              </Text>
            </Pressable>
          </View>
        ) : stillLoading ? (
          Platform.OS === 'ios' ? (
            <View style={styles.emptyCenter}>
              <ActivityIndicator size="small" />
            </View>
          ) : (
            <ChatShimmer />
          )
        ) : (
          <AgentKeyboardBackground><View style={styles.emptyCenter}>
            <Text style={[styles.slowBody, { color: isDark ? '#8a8a8a' : colors.textTertiary }]}>
              Type a message below to start.
            </Text>
          </View></AgentKeyboardBackground>
        )}
        </IosAgentOwl>
        <ExtensionUiDialog sessionId={sessionId} request={session.pendingExtensionUiRequest as LegacyPendingUiRequest | null} />
        <PromptInput
            nativeVoiceControlsRef={composerVoice.nativeVoiceControlsRef}
            onNativeVoiceListeningChange={composerVoice.onNativeVoiceListeningChange}
          sessionId={sessionId}
          onSend={handleSend}
          isStreaming={session.isStreaming}
          onAbort={handleAbort}
          sessionReady={session.isReady}
          disabled={inputBlocked || !session.isReady || !!session.pendingExtensionUiRequest}
          allowTypingWhileDisabled={!inputBlocked}
          stackedAbove={!!session.pendingExtensionUiRequest}
          errorMessage={alertMessage}
          onClearError={clearAlert}
        />
      </View>
    </Animated.View>
    </MobileDiffSheetProvider>
    </DiffPanelProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  editorColumn: { flex: 1 },
  connectionNotice: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10 },
  connectionText: { fontSize: 12, fontWeight: '500', flexShrink: 1 },
  emptyCenter: { flex: 1, alignItems: "center" as const, justifyContent: "center" as const, paddingHorizontal: 32, gap: 10 },
  slowTitle: { fontSize: 17, fontWeight: "600" as const, textAlign: "center" as const },
  slowBody: { fontSize: 14, lineHeight: 20, textAlign: "center" as const },
  retryBtn: { marginTop: 8, minWidth: 160, borderRadius: 999, paddingHorizontal: 20, paddingVertical: 12, alignItems: "center" as const },
  retryBtnText: { fontSize: 15, fontWeight: "600" as const },
});
