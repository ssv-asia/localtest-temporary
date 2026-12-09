import { useRef, useEffect, useState, useCallback, useMemo } from "react";
import {
  Animated,
  Alert,
  Keyboard,
  LayoutAnimation,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TextInputKeyPressEventData,
  View,
} from "react-native";
import { Plus, ArrowUp, Mic, Square, FolderOpen, ChevronDown, KeyboardOff } from "lucide-react-native";
import * as DocumentPicker from "expo-document-picker";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "@react-navigation/native";

import { Fonts, WorkspaceColors } from "@/constants/theme";
import { formatAgentModeLabel } from "@/features/agent/mode";
import { useAgentSession, useAgentConfig, usePiClient } from "@expertai/client";
import { useResponsiveLayout } from "@/features/navigation/hooks/use-responsive-layout";
import { useSpeechRecognition } from "@/features/speech/hooks/use-speech-recognition";
import { useSpeechSettingsStore } from "@/features/speech/store";

import {
  SlashCommand,
  Attachment,
} from "./constants";
import { usePromptTheme } from "./use-theme-colors";
import { SlashCommandDropdown } from "./slash-command-dropdown";
import { AttachmentChips } from "./attachment-chips";
import { Toolbar } from "./toolbar";
import { MobileModelSheet } from "./mobile-model-sheet";
import { MobileEffortSheet } from "./mobile-effort-sheet";
import { WaveformBars } from "./waveform-bars";
import { VoiceInputButton, type VoiceInputControls } from "@/components/voice-input-button";
import { ToolbarSkeleton } from "./toolbar-skeleton";
import { ContextUsageRing } from "./context-usage-ring";
import { useDraftStore } from "./draft-store";
import { useWorkspaceStore } from "@/features/workspace/store";
import { FileBrowserSheet } from "@/features/workspace/components/file-browser-sheet";
import type { AgentConfigHandle } from "@expertai/client";

const EMPTY_SLASH_COMMANDS: SlashCommand[] = [];
const BUILTIN_COMMANDS: SlashCommand[] = [
  { name: "chat", description: "Switch to chat mode" },
  { name: "plan", description: "Switch to plan mode" },
  { name: "compact", description: "Compact conversation history" },
];

type PromptKeyPressEventData = TextInputKeyPressEventData & {
  shiftKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
};

type QueueBehavior = "steer" | "followUp";
export type AgentExecutionTarget = "auto" | "cloud" | "computer";

function formatQueueBehaviorLabel(behavior: QueueBehavior): string {
  return behavior === "followUp" ? "Follow up" : "Steer";
}

interface PromptInputProps {
  sessionId?: string | null;
  onSend?: (
    text: string,
    attachments: Attachment[],
    options?: { queueBehavior?: QueueBehavior },
  ) => Promise<void> | void;
  isStreaming?: boolean;
  onAbort?: () => void;
  disabled?: boolean;
  /** Keep composing enabled while the paired runtime is connecting, but prevent
   *  sending until the parent confirms the backend is ready. */
  readyToSend?: boolean;
  sessionReady?: boolean;
  allowTypingWhileDisabled?: boolean;
  stackedAbove?: boolean;
  errorMessage?: string | null;
  onClearError?: () => void;
  /** Fired the first time the composer gains focus — lets the parent warm up a
   *  session while the user is still typing, so the first send isn't blocked on a
   *  cold ~2.5s backend spawn. */
  onFirstFocus?: () => void;
  onComposerFocusChange?: (focused: boolean) => void;
  /** Share the composer with Cloud Agent while hiding paired-computer controls. */
  cloudMode?: boolean;
  /** Use the existing Agent Chat model/mode controls with a Gateway-backed runtime. */
  agentConfigOverride?: AgentConfigHandle;
  /** Cloud keeps the original composer affordances, routed to managed archives. */
  onCloudCreateArchive?: () => void;
  onCloudOpenArchives?: () => void;
  runtimeTarget?: AgentExecutionTarget;
  onRuntimeTargetChange?: (target: AgentExecutionTarget) => void;
  computerConnected?: boolean;
  placeholder?: string;
  draftKey?: string;
  nativeVoiceControlsRef?: React.Ref<VoiceInputControls>;
  onNativeVoiceListeningChange?: (listening: boolean) => void;
}

export function PromptInput({
  sessionId,
  onSend,
  isStreaming,
  onAbort,
  disabled,
  readyToSend = true,
  sessionReady = true,
  allowTypingWhileDisabled = false,
  stackedAbove = false,
  errorMessage,
  onClearError,
  onFirstFocus,
  onComposerFocusChange,
  cloudMode = false,
  agentConfigOverride,
  onCloudCreateArchive,
  onCloudOpenArchives,
  runtimeTarget = "auto",
  onRuntimeTargetChange,
  computerConnected = false,
  placeholder,
  draftKey: draftKeyOverride,
  nativeVoiceControlsRef,
  onNativeVoiceListeningChange,
}: PromptInputProps) {
  const theme = usePromptTheme();
  const screenFocused = useIsFocused();
  const { isWideScreen } = useResponsiveLayout();
  const inputRef = useRef<TextInput>(null);
  const shouldAnimateEntry = !sessionId;
  const isStartingSession = !!sessionId && !sessionReady;
  const canComposeWhileDisabled =
    allowTypingWhileDisabled && isStartingSession;
  const inputDisabled = !!disabled && !canComposeWhileDisabled;
  const sendDisabled = !!disabled || !readyToSend;
  const agentSession = useAgentSession(sessionId ?? null);
  const streamedMode = agentSession.mode;
  const localAgentConfig = useAgentConfig(sessionReady && !cloudMode ? (sessionId ?? null) : null);
  const agentConfig = agentConfigOverride ?? localAgentConfig;

  // Context usage: input + output + cacheRead + cacheWrite against context window
  const contextUsage = useMemo(() => {
    const contextWindow = agentConfig.state?.model?.contextWindow;
    if (!contextWindow) return null;
    const msgs = agentSession.messages as {
      role: string;
      usage?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number };
    }[];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const msg = msgs[i];
      if (msg.role === "assistant" && msg.usage) {
        const u = msg.usage;
        const used = (u.input ?? 0) + (u.output ?? 0) + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0);
        if (used <= 0) continue;
        return { used, total: contextWindow };
      }
    }
    return null;
  }, [agentSession.messages, agentConfig.state?.model?.contextWindow]);

  const piClient = usePiClient();
  const { data: backendCommands } = useQuery({
    queryKey: ["slash-commands", sessionId],
    queryFn: async () => {
      if (!sessionId) return [];
      const result = await piClient.api.getCommands(sessionId);
      return (
        result.commands?.map((c) => ({
          name: c.name,
          description: c.description ?? "",
        })) ?? []
      );
    },
    enabled: !!sessionId && sessionReady,
    staleTime: 30_000,
    retry: 2,
    retryDelay: 1000,
    refetchOnMount: true,
  });
  const slashCommands = useMemo(() => {
    const backend = backendCommands ?? EMPTY_SLASH_COMMANDS;
    const backendNames = new Set(backend.map((c) => c.name));
    const builtins = BUILTIN_COMMANDS.filter((c) => !backendNames.has(c.name));
    return [...backend, ...builtins];
  }, [backendCommands]);

  // --- UI state ---
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [hideBottomForKeyboard, setHideBottomForKeyboard] = useState(false);
  const [mobileSheet, setMobileSheet] = useState<null | "model" | "effort">(null);
  const [fileBrowserOpen, setFileBrowserOpen] = useState(false);
  const [toolbarPopoverOpen, setToolbarPopoverOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [entryDone, setEntryDone] = useState(false);
  const toolbarHiddenKeepLayout = !isWideScreen && !!mobileSheet;
  const iosCloud = Platform.OS === "ios" && cloudMode;
  const compactCloudControls = iosCloud && !!agentConfigOverride && (isFocused || keyboardVisible);
  const compactPairedControls = Platform.OS === "ios" && !cloudMode && (isFocused || keyboardVisible);
  const compactModelName = agentConfig.state?.model?.name || "Expert AI";
  const toolbarCollapsed = !isWideScreen && hideBottomForKeyboard;
  const toolbarOverlap = Platform.OS === "web" || isWideScreen ? -4 : -1;
  const shouldOverlaySlashCommands = Platform.OS === "web" || isWideScreen;
  const toolbarSkeleton = useMemo(
    () => <ToolbarSkeleton isDark={theme.isDark} />,
    [theme.isDark],
  );

  const closeMobileSheet = useCallback(() => {
    LayoutAnimation.configureNext(
      LayoutAnimation.create(200, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity),
    );
    setMobileSheet(null);
  }, []);

  // --- Keyboard ---
  useEffect(() => {
    if (Platform.OS === "web") return;
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSub = Keyboard.addListener(showEvent, (e) => {
      const duration = (e as any).duration ?? 250;
      LayoutAnimation.configureNext(
        LayoutAnimation.create(duration, LayoutAnimation.Types.keyboard, LayoutAnimation.Properties.opacity),
      );
      setKeyboardVisible(true);
      setHideBottomForKeyboard(true);
    });
    const hideSub = Keyboard.addListener(hideEvent, (e) => {
      const duration = (e as any).duration ?? 250;
      LayoutAnimation.configureNext(
        LayoutAnimation.create(duration, LayoutAnimation.Types.keyboard, LayoutAnimation.Properties.opacity),
      );
      setKeyboardVisible(false);
      setHideBottomForKeyboard(false);
    });
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  // --- Speech ---
  const speechLoaded = useSpeechSettingsStore((s) => s.loaded);
  const loadSpeechSettings = useSpeechSettingsStore((s) => s.load);
  useEffect(() => {
    if (!speechLoaded) loadSpeechSettings();
  }, [speechLoaded, loadSpeechSettings]);

  const draftKey = draftKeyOverride ?? sessionId ?? "__new__";
  const prevDraftKeyRef = useRef(draftKey);
  useEffect(() => {
    const prev = prevDraftKeyRef.current;
    if (prev !== draftKey) {
      if (!(Platform.OS === 'ios' && cloudMode)) useDraftStore.getState().migrateDraft(prev, draftKey);
      prevDraftKeyRef.current = draftKey;
    }
  }, [cloudMode, draftKey]);
  const text = useDraftStore((s) => s.getText(draftKey));
  const attachments = useDraftStore((s) => s.getAttachments(draftKey));
  const setText = useCallback((v: string) => useDraftStore.getState().setText(draftKey, v), [draftKey]);
  const workspaceCount = useWorkspaceStore((s) => s.workspaces.length);
  const addWorkspace = useWorkspaceStore((s) => s.addWorkspace);
  const addPathToDraft = useCallback((path: string, isDirectory: boolean) => {
    const reference = `Use this computer path as context (${isDirectory ? "folder" : "file"}): ${path}`;
    setText(text.trim() ? `${text.trimEnd()}\n\n${reference}` : reference);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [inputRef, setText, text]);
  const createWorkspaceFromPath = useCallback(async (path: string) => {
    const normalized = path.replace(/[\\/]+$/, "");
    const title = normalized.split(/[\\/]/).filter(Boolean).at(-1) || "New workspace";
    try {
      await addWorkspace({ title, path, color: WorkspaceColors[workspaceCount % WorkspaceColors.length] });
      Alert.alert("Workspace added", `${title} is ready in Computer workspaces.`);
    } catch (error) {
      Alert.alert("Could not add workspace", error instanceof Error ? error.message : "Please try again.");
    }
  }, [addWorkspace, workspaceCount]);
  const setAttachments = useCallback((v: Attachment[] | ((prev: Attachment[]) => Attachment[])) => {
    const store = useDraftStore.getState();
    if (typeof v === "function") {
      store.setAttachments(draftKey, v(store.getAttachments(draftKey)));
    } else {
      store.setAttachments(draftKey, v);
    }
  }, [draftKey]);
  const [showCommands, setShowCommands] = useState(false);
  const [nativeSpeechError, setNativeSpeechError] = useState<string | null>(null);
  const [filteredCommands, setFilteredCommands] = useState<SlashCommand[]>([]);
  const [slashIndex, setSlashIndex] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const trimmedText = text.trim();
  const hasDraft = trimmedText.length > 0 || attachments.length > 0;
  const showAbortButton = !!isStreaming && !hasDraft;
  const ordinaryCloudSend = Platform.OS === 'ios' && !!cloudMode;
  const showQueueActions = !!isStreaming && hasDraft && !ordinaryCloudSend;

  const textBeforeSpeechRef = useRef("");
  const handleSpeechInterim = useCallback((interim: string) => {
    const result = textBeforeSpeechRef.current + (textBeforeSpeechRef.current ? " " : "") + interim;
    setText(result);
  }, [setText]);
  const handleSpeechFinal = useCallback((final: string) => {
    const base = textBeforeSpeechRef.current;
    const newText = base + (base ? " " : "") + final;
    setText(newText);
    textBeforeSpeechRef.current = newText;
  }, [setText]);
  const iosSpeechDraft = useRef<{ key: string; base: string; last: string } | null>(null);
  useEffect(() => {
    iosSpeechDraft.current = null;
  }, [draftKey, screenFocused]);
  const handleNativeSpeechStart = () => {
    const base = useDraftStore.getState().getText(draftKey);
    textBeforeSpeechRef.current = base;
    if (Platform.OS === 'ios') iosSpeechDraft.current = { key: draftKey, base, last: base };
    setNativeSpeechError(null);
  };
  const handleNativeSpeechTranscript = useCallback((transcript: string) => {
    const phrase = transcript.trim();
    if (!phrase) return;
    if (Platform.OS === 'ios') {
      const active = iosSpeechDraft.current;
      if (!screenFocused || !active || active.key !== draftKey) return;
      // Ignore late speech if the draft was edited or sent while the mic was active.
      if (useDraftStore.getState().getText(draftKey) !== active.last) {
        iosSpeechDraft.current = null;
        return;
      }
      active.last = active.base + (active.base ? " " : "") + phrase;
      setText(active.last);
      return;
    }
    const base = textBeforeSpeechRef.current;
    setText(base + (base ? " " : "") + phrase);
  }, [draftKey, screenFocused, setText]);
  const {
    isListening, start: startListening, stop: stopListening,
    error: speechError, clearError: clearSpeechError, audioLevel,
  } = useSpeechRecognition(handleSpeechInterim, handleSpeechFinal);

  const isListeningRef = useRef(false);
  useEffect(() => { isListeningRef.current = isListening; }, [isListening]);

  const handleMicPress = useCallback(() => {
    if (inputDisabled) return;
    if (isListening) stopListening();
    else { textBeforeSpeechRef.current = text; startListening(); }
  }, [inputDisabled, isListening, text, startListening, stopListening]);

  // --- Auto-grow ---
  const MIN_LINES = 2;
  const MAX_LINES = 6;
  const lineCount = Math.min(Math.max(text.split("\n").length, MIN_LINES), MAX_LINES);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const el = inputRef.current as any;
    const textarea = el?.querySelector?.("textarea") ?? el;
    if (textarea && textarea.tagName === "TEXTAREA") {
      textarea.rows = lineCount;
      textarea.style.resize = "none";
    }
  }, [lineCount]);

  // --- Animations ---
  const dropdownAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(shouldAnimateEntry ? 20 : 0)).current;
  const fadeAnim = useRef(new Animated.Value(shouldAnimateEntry ? 0 : 1)).current;

  useEffect(() => {
    if (!shouldAnimateEntry) { setEntryDone(true); return; }
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 350, delay: 150, useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, tension: 120, friction: 14, delay: 150, useNativeDriver: true }),
    ]).start(() => setEntryDone(true));
  }, [fadeAnim, shouldAnimateEntry, slideAnim]);

  useEffect(() => {
    Animated.spring(dropdownAnim, { toValue: showCommands ? 1 : 0, tension: 300, friction: 26, useNativeDriver: true }).start();
  }, [dropdownAnim, showCommands]);

  useEffect(() => {
    if (Platform.OS !== "web" || inputDisabled) return;
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.target as HTMLElement)?.isContentEditable) return;
      if ((e.metaKey || e.ctrlKey) && (e.key === "v" || e.key === "V")) {
        inputRef.current?.focus();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.length !== 1) return;
      inputRef.current?.focus();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [inputDisabled]);

  // --- Send / abort ---
  const clearDraft = useDraftStore((s) => s.clearDraft);
  const sendDraft = useCallback(async (queueBehavior?: QueueBehavior) => {
    if (!hasDraft) return;
    // Preserve exact Markdown whitespace only for explicit iOS Cloud Agent
    // archive edits. Ordinary prompts retain the established trim behavior.
    const savedText = Platform.OS === 'ios' && cloudMode && /^\s*\/archive[ \t]+edit[ \t]+[^\r\n]+\r?\n/i.test(text)
      ? text : trimmedText;
    const savedAttachments = [...attachments];
    clearDraft(draftKey); setShowCommands(false);
    textBeforeSpeechRef.current = "";
    onClearError?.();
    try {
      await onSend?.(savedText, savedAttachments, { queueBehavior });
    } catch {
      const store = useDraftStore.getState();
      if (!store.getText(draftKey)) setText(savedText);
      if (!store.getAttachments(draftKey).length) setAttachments(savedAttachments);
    }
  }, [attachments, clearDraft, cloudMode, draftKey, hasDraft, onClearError, onSend, setText, setAttachments, text, trimmedText]);

  const handleSubmit = useCallback(() => {
    if (sendDisabled) return;
    if (showAbortButton) { onAbort?.(); return; }
    void sendDraft(isStreaming && !ordinaryCloudSend ? "steer" : undefined);
  }, [isStreaming, ordinaryCloudSend, onAbort, sendDraft, sendDisabled, showAbortButton]);

  // --- Slash commands ---
  const handleTextChange = useCallback((value: string) => {
    setText(value);
    if (isListeningRef.current) {
      textBeforeSpeechRef.current = value;
    }
    const slashMatch = value.match(/(?:^|\s)\/([\w:-]*)$/);
    if (slashMatch) {
      const query = slashMatch[1].toLowerCase();
      const matches = slashCommands.filter((cmd) => cmd.name.toLowerCase().startsWith(query));
      setFilteredCommands(matches);
      setSlashIndex(0);
      setShowCommands(matches.length > 0);
    } else {
      setShowCommands(false);
    }
  }, [setText, slashCommands]);

  const handleSelectCommand = useCallback((command: SlashCommand) => {
    const newText = text.replace(/(?:^|\s)\/([\w:-]*)$/, (match) => {
      const prefix = match.startsWith(" ") ? " " : "";
      return `${prefix}/${command.name} `;
    });
    setText(newText);
    setShowCommands(false);
    inputRef.current?.focus();
  }, [setText, text]);

  // --- Attachments ---
  const storeAddAttachment = useDraftStore((s) => s.addAttachment);
  const storeRemoveAttachment = useDraftStore((s) => s.removeAttachment);

  const addAttachment = useCallback((att: Attachment) => {
    storeAddAttachment(draftKey, att);
  }, [draftKey, storeAddAttachment]);

  const removeAttachment = useCallback((id: string) => {
    storeRemoveAttachment(draftKey, id);
  }, [draftKey, storeRemoveAttachment]);

  const handleFilePick = useCallback(async () => {
    if (inputDisabled) return;
    if (Platform.OS === "web") { fileInputRef.current?.click(); return; }
    const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    if (!result.canceled && result.assets) {
      for (const asset of result.assets) {
        const isImage = asset.mimeType?.startsWith("image/");
        addAttachment({
          id: `${Date.now()}-${Math.random()}`,
          name: asset.name,
          type: isImage ? "image" : "file",
          uri: asset.uri,
          size: asset.size ?? undefined,
        });
      }
    }
  }, [addAttachment, inputDisabled]);

  const handleWebFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const isImage = file.type.startsWith("image/");
      const att: Attachment = {
        id: `${Date.now()}-${Math.random()}`,
        name: file.name,
        type: isImage ? "image" : "file",
        size: file.size,
      };
      if (isImage) {
        const reader = new FileReader();
        reader.onload = () => { att.preview = reader.result as string; addAttachment({ ...att }); };
        reader.readAsDataURL(file);
      } else {
        addAttachment(att);
      }
    }
    e.target.value = "";
  }, [addAttachment]);

  // --- Keyboard nav for slash commands ---
  const handleKeyPress = useCallback((e: NativeSyntheticEvent<PromptKeyPressEventData>) => {
    const { key, shiftKey, isComposing, keyCode } = e.nativeEvent;
    const isShiftEnter = key === "Enter" && shiftKey;
    const isImeComposing = isComposing === true || keyCode === 229;
    const PAGE_SIZE = 7;

    if (showCommands && filteredCommands.length > 0) {
      if (key === "ArrowUp") { e.preventDefault?.(); setSlashIndex((prev) => prev <= 0 ? filteredCommands.length - 1 : prev - 1); return; }
      if (key === "ArrowDown") { e.preventDefault?.(); setSlashIndex((prev) => prev >= filteredCommands.length - 1 ? 0 : prev + 1); return; }
      if (key === "PageUp") { e.preventDefault?.(); setSlashIndex((prev) => Math.max(0, prev - PAGE_SIZE)); return; }
      if (key === "PageDown") { e.preventDefault?.(); setSlashIndex((prev) => Math.min(filteredCommands.length - 1, prev + PAGE_SIZE)); return; }
      if (key === "Home") { e.preventDefault?.(); setSlashIndex(0); return; }
      if (key === "End") { e.preventDefault?.(); setSlashIndex(filteredCommands.length - 1); return; }
      if (key === "Tab" || (key === "Enter" && !isShiftEnter)) { e.preventDefault?.(); handleSelectCommand(filteredCommands[slashIndex]); return; }
      if (key === "Escape") { setShowCommands(false); return; }
    }

    if (Platform.OS === "web" && key === "Enter" && !isShiftEnter) {
      if (isImeComposing) return;
      e.preventDefault?.();
      handleSubmit();
    }
  }, [filteredCommands, handleSelectCommand, handleSubmit, showCommands, slashIndex]);

  // =========================================================================
  // Render
  // =========================================================================

  return (
    <Animated.View
      style={[
        styles.wrapper,
        {
          opacity: fadeAnim,
          transform: [{ translateY: slideAnim }],
          paddingBottom: iosCloud ? 10 : keyboardVisible && !isWideScreen ? 24 : 12,
        },
      ]}
    >
      {/* Send error */}
      {!!errorMessage && (
        <Pressable
          onPress={onClearError}
          style={[styles.sendError, { backgroundColor: theme.isDark ? "#3a1a1a" : "#FEE2E2" }]}
        >
          <Text style={[styles.sendErrorText, { color: theme.isDark ? "#FCA5A5" : "#DC2626" }]}>
            {errorMessage}
          </Text>
        </Pressable>
      )}

      {/* Speech error */}
      {(Platform.OS === "web" ? speechError : nativeSpeechError) && (
        <Pressable
          onPress={() => {
            if (Platform.OS === "web") clearSpeechError();
            else setNativeSpeechError(null);
          }}
          style={[styles.speechError, { backgroundColor: theme.isDark ? "#3a1a1a" : "#FEE2E2" }]}
        >
          <Text style={[styles.speechErrorText, { color: theme.isDark ? "#FCA5A5" : "#DC2626" }]}>
            {Platform.OS === "web" ? speechError : nativeSpeechError}
          </Text>
        </Pressable>
      )}

      <View style={styles.composerStack}>
        {showCommands && (
          <SlashCommandDropdown
            commands={filteredCommands}
            selectedIndex={slashIndex}
            dropdownAnim={dropdownAnim}
            overlay={shouldOverlaySlashCommands}
            onSelect={handleSelectCommand}
          />
        )}

        {/* Input card */}
        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: theme.cardBg,
              borderColor: theme.cardBorder,
              borderTopLeftRadius:
                (showCommands && !shouldOverlaySlashCommands) || stackedAbove ? 0 : 12,
              borderTopRightRadius:
                (showCommands && !shouldOverlaySlashCommands) || stackedAbove ? 0 : 12,
              marginBottom: toolbarOverlap,
              ...(entryDone
                ? Platform.OS === "web"
                  ? {
                      boxShadow: isFocused ? "0px 2px 6px rgba(0, 0, 0, 0.08)" : "0px 0px 0px rgba(0, 0, 0, 0)",
                      transitionProperty: "box-shadow",
                      transitionDuration: "180ms",
                      transitionTimingFunction: "ease",
                    }
                  : {
                      boxShadow: isFocused
                        ? `0px ${Platform.OS === "ios" ? 2 : 3}px ${Platform.OS === "ios" ? 5 : 8}px rgba(0, 0, 0, ${Platform.OS === "ios" ? 0.07 : 0.1})`
                        : "0px 0px 0px rgba(0, 0, 0, 0)",
                      elevation: isFocused ? 2 : 0,
                    }
                : {}),
            } as any,
          ]}
        >
        <TextInput
          ref={inputRef}
          placeholder={placeholder ?? "Ask anything..."}
          placeholderTextColor={theme.textMuted}
          style={[
            styles.input,
            { color: theme.textPrimary },
            sendDisabled && !canComposeWhileDisabled && { opacity: 0.5 },
          ]}
          editable={!inputDisabled}
          multiline
          numberOfLines={lineCount}
          {...(Platform.OS === "web" ? ({ rows: lineCount } as any) : {})}
          value={text}
          onChangeText={handleTextChange}
          onKeyPress={handleKeyPress}
          onTouchStart={undefined}
          onFocus={() => { setIsFocused(true); onComposerFocusChange?.(true); onFirstFocus?.(); }}
          onBlur={() => { setIsFocused(false); onComposerFocusChange?.(false); }}
          accessibilityLabel="Prompt input"
          accessibilityHint="Press Enter to send, Shift+Enter for a new line, and type / for commands."
        />

        <AttachmentChips attachments={attachments} onRemove={removeAttachment} />

        <View style={styles.actionRow}>
          {!cloudMode && Platform.OS === "web" && (
            <input
              ref={fileInputRef as any}
              type="file"
              multiple
              accept="image/*,.pdf,.txt,.md,.json,.csv,.js,.ts,.tsx,.jsx,.py,.go,.rs,.java,.c,.cpp,.h"
              onChange={handleWebFileChange as any}
              style={{ display: "none" }}
            />
          )}
          {cloudMode ? <Pressable
            style={styles.attachButton}
            onPress={onCloudCreateArchive}
            disabled={inputDisabled}
            accessibilityRole="button"
            accessibilityLabel="Create a private archive"
          >
            <Plus size={18} color={theme.textMuted} strokeWidth={1.8} />
          </Pressable> : <Pressable
            style={styles.attachButton}
            onPress={handleFilePick}
            disabled={inputDisabled}
            accessibilityRole="button"
            accessibilityLabel="Attach file"
          >
            <Plus size={18} color={theme.textMuted} strokeWidth={1.8} />
          </Pressable>}
          {cloudMode ? <Pressable
            style={styles.attachButton}
            onPress={onCloudOpenArchives}
            disabled={inputDisabled}
            accessibilityRole="button"
            accessibilityLabel="Browse private archives"
          >
            <FolderOpen size={17} color={theme.textMuted} strokeWidth={1.8} />
          </Pressable> : <Pressable
            style={styles.attachButton}
            onPress={() => setFileBrowserOpen(true)}
            disabled={inputDisabled}
            accessibilityRole="button"
            accessibilityLabel="Browse computer files and folders"
          >
            <FolderOpen size={17} color={theme.textMuted} strokeWidth={1.8} />
          </Pressable>}
          {Platform.OS !== "web" ? (
            (Platform.OS !== "ios" || screenFocused) && <VoiceInputButton
              color={theme.textMuted}
              disabled={inputDisabled}
              controlsRef={nativeVoiceControlsRef}
              onListeningChange={onNativeVoiceListeningChange}
              onTranscript={handleNativeSpeechTranscript}
              onStart={handleNativeSpeechStart}
              onError={setNativeSpeechError}
            />
          ) : isListening ? (
            <Pressable style={styles.micWaveRow} onPress={handleMicPress} accessibilityRole="button" accessibilityLabel="Stop recording">
              <Square size={12} color="#EF4444" strokeWidth={2} fill="#EF4444" />
              <WaveformBars audioLevel={audioLevel} />
            </Pressable>
          ) : (
            <Pressable style={styles.micButton} onPress={handleMicPress} disabled={inputDisabled} accessibilityRole="button" accessibilityLabel="Start voice input">
              <Mic size={16} color={theme.textMuted} strokeWidth={1.8} />
            </Pressable>
          )}
          {compactCloudControls ? <>
            <Pressable testID="ios-cloud-composer-model" accessibilityRole="button"
              accessibilityLabel={"Choose model. Current model: " + compactModelName} disabled={!sessionReady}
              onPress={() => { Keyboard.dismiss(); setMobileSheet("model"); }}
              style={styles.compactModel}>
              <Text numberOfLines={1} style={{ color: theme.textSecondary, flexShrink: 1, fontFamily: Fonts.sansMedium, fontSize: 12 }}>{compactModelName}</Text>
              <ChevronDown size={13} color={theme.textMuted} />
            </Pressable>
            <Pressable testID="ios-cloud-dismiss-keyboard" accessibilityRole="button" accessibilityLabel="Hide keyboard"
              onPress={() => { inputRef.current?.blur(); Keyboard.dismiss(); }} style={styles.compactKeyboardButton}>
              <KeyboardOff size={19} color={theme.textMuted} />
            </Pressable>
          </> : <View style={{ flex: 1 }} />}
          {contextUsage && !compactCloudControls ? (
            <ContextUsageRing used={contextUsage.used} total={contextUsage.total} isDark={theme.isDark} />
          ) : null}
          {showQueueActions ? (
            <View style={styles.queueActionGroup}>
              {(["steer", "followUp"] as QueueBehavior[]).map((behavior) => (
                <Pressable
                  key={behavior}
                  accessibilityRole="button"
                  accessibilityLabel={`Send as ${formatQueueBehaviorLabel(behavior)}`}
                  onPress={() => sendDraft(behavior)}
                  disabled={sendDisabled}
                  style={({ pressed }) => [
                    styles.queueActionButton,
                    {
                      backgroundColor: theme.isDark ? "#242422" : "#EFEDE8",
                      borderColor: theme.cardBorder,
                      opacity: sendDisabled ? 0.45 : pressed ? 0.82 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.queueActionText, { color: theme.textSecondary }]}>
                    {formatQueueBehaviorLabel(behavior)}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showAbortButton ? "Stop generation" : "Send message"}
              onPress={handleSubmit}
              disabled={sendDisabled || (!showAbortButton && !hasDraft)}
              style={({ pressed }) => [
                styles.sendButton,
                {
                  backgroundColor: theme.isDark ? "#4d4d4b" : theme.colors.text,
                  opacity: (sendDisabled || (!showAbortButton && !hasDraft)) ? 0.45 : pressed ? 0.85 : 1,
                },
              ]}
            >
              {showAbortButton ? (
                <Square size={12} color="#FFFFFF" strokeWidth={2} fill="#FFFFFF" />
              ) : (
                <ArrowUp size={16} color={theme.isDark ? "#fefdfd" : theme.colors.background} strokeWidth={2} />
              )}
            </Pressable>
          )}
        </View>
        </Animated.View>
      </View>

      {compactPairedControls && <View style={styles.compactPairedRow}>
        {!!sessionId && sessionReady ? <Pressable testID="ios-paired-composer-model" accessibilityRole="button"
          accessibilityLabel={"Choose model. Current model: " + compactModelName}
          onPress={() => { inputRef.current?.blur(); Keyboard.dismiss(); setMobileSheet("model"); }}
          style={styles.compactModel}>
          <Text numberOfLines={1} style={{ color: theme.textSecondary, flexShrink: 1, fontFamily: Fonts.sansMedium, fontSize: 12 }}>{compactModelName}</Text>
          <ChevronDown size={13} color={theme.textMuted} />
        </Pressable> : <View style={{ flex: 1 }} />}
        <Pressable testID="ios-paired-dismiss-keyboard" accessibilityRole="button" accessibilityLabel="Hide keyboard"
          onPress={() => { inputRef.current?.blur(); Keyboard.dismiss(); }} style={styles.compactKeyboardButton}>
          <KeyboardOff size={19} color={theme.textMuted} />
        </Pressable>
      </View>}

      {(cloudMode && !agentConfigOverride) || compactPairedControls || compactCloudControls ? null : <View
        style={[
          styles.bottomControlsWrap,
          toolbarPopoverOpen && styles.bottomControlsWrapElevated,
          toolbarHiddenKeepLayout && styles.bottomControlsHidden,
          toolbarCollapsed && styles.bottomControlsCollapsed,
        ]}
      >
        {cloudMode && agentConfigOverride && onRuntimeTargetChange ? (
          <View style={styles.executionTargetRow}>
            <Text style={{ color: theme.textMuted, fontFamily: Fonts.sans, fontSize: 11 }}>Run with</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Execution target: ${runtimeTarget === "auto" ? "Automatic" : runtimeTarget === "cloud" ? "Cloud archive" : "Paired computer"}. Change target.`}
              onPress={() => Alert.alert("Choose where the agent works", "Automatic answers through Expert AI Cloud first. It uses the paired computer only when your request needs local files or commands. Cloud archive always uses your private archive.", [
                { text: "Automatic", onPress: () => onRuntimeTargetChange("auto") },
                { text: "Cloud archive", onPress: () => onRuntimeTargetChange("cloud") },
                ...(computerConnected ? [{ text: "Paired computer", onPress: () => onRuntimeTargetChange("computer") }] : [{ text: "Paired computer offline", onPress: () => Alert.alert("Computer unavailable", "Reconnect your computer to run local files or commands.") }]),
                { text: "Cancel", style: "cancel" },
              ])}
              style={({ pressed }) => [styles.executionTargetButton, { backgroundColor: theme.toolbarBg, borderColor: theme.toolbarBorder }, pressed && { opacity: 0.7 }]}
            >
              <Text style={{ color: theme.textPrimary, fontFamily: Fonts.sansMedium, fontSize: 11 }}>{runtimeTarget === "auto" ? "Automatic" : runtimeTarget === "cloud" ? "Cloud archive" : "Paired computer"}  ▾</Text>
            </Pressable>
          </View>
        ) : null}
        {cloudMode && agentConfigOverride?.source === "gateway" && runtimeTarget === "computer" ? (
          <Text style={{ color: theme.textMuted, fontFamily: Fonts.sans, fontSize: 11 }}>Direct paired runs use the computer’s own model.</Text>
        ) : null}
        <Toolbar
          sessionId={sessionId}
          isWideScreen={isWideScreen}
          onOpenMobileSheet={setMobileSheet}
          onDropdownOpenChange={setToolbarPopoverOpen}
          inputRef={inputRef}
          skeleton={toolbarSkeleton}
          modeLabel={
            sessionId && sessionReady && streamedMode
              ? formatAgentModeLabel(streamedMode)
              : null
          }
          ready={!!sessionReady && (!!sessionId || !!agentConfigOverride)}
          config={agentConfig}
        />
      </View>}

      {sessionReady && mobileSheet === "model" && (
        <MobileModelSheet visible sessionId={sessionId} onClose={closeMobileSheet} config={agentConfig} />
      )}
      {sessionReady && mobileSheet === "effort" && (
        <MobileEffortSheet visible sessionId={sessionId} onClose={closeMobileSheet} config={agentConfig} />
      )}
      {!cloudMode && <FileBrowserSheet
        visible={fileBrowserOpen}
        onClose={() => setFileBrowserOpen(false)}
        onUsePath={addPathToDraft}
        onChooseFolder={createWorkspaceFromPath}
      />}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    maxWidth: 1080,
    alignSelf: "center",
    width: "100%",
    overflow: "visible",
  },
  sendError: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginBottom: 6,
  },
  sendErrorText: {
    fontSize: 12,
    fontFamily: Fonts.sans,
  },
  speechError: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginBottom: 6,
  },
  speechErrorText: {
    fontSize: 12,
    fontFamily: Fonts.sans,
  },
  composerStack: {
    position: "relative",
    overflow: "visible",
    zIndex: Platform.OS === "android" ? 8 : 10,
  },
  card: {
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    borderWidth: 0.633,
    position: "relative",
    zIndex: Platform.OS === "android" ? 5 : 8,
  },
  input: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
    fontSize: 15,
    fontFamily: Fonts.sans,
    outlineStyle: "none" as never,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  compactPairedRow: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end" },
  compactModel: { flex: 1, minWidth: 44, minHeight: 44, flexDirection: "row", gap: 4, alignItems: "center", justifyContent: "center" },
  compactKeyboardButton: { width: 44, minHeight: 44, justifyContent: "center", alignItems: "center" },
  attachButton: {
    width: 32,
    height: 32,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  micButton: {
    width: 32,
    height: 32,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  micWaveRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 32,
    paddingHorizontal: 4,
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  queueActionGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  queueActionButton: {
    height: 36,
    borderRadius: 999,
    borderWidth: 0.633,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  queueActionText: {
    fontSize: 12,
    fontFamily: Fonts.sansMedium,
  },
  executionTargetRow: {
    minHeight: 28,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  executionTargetButton: {
    minHeight: 26,
    paddingHorizontal: 10,
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(150,150,150,0.4)",
  },
  bottomControlsWrap: {
    overflow: "visible",
    position: "relative",
    zIndex: Platform.OS === "android" ? 4 : 7,
  },
  bottomControlsWrapElevated: {
    zIndex: Platform.OS === "android" ? 12 : 12,
  },
  bottomControlsHidden: {
    opacity: 0,
    pointerEvents: "none" as const,
  },
  bottomControlsCollapsed: {
    height: 0,
    overflow: "hidden" as const,
    opacity: 0,
    pointerEvents: "none" as const,
  },
});

