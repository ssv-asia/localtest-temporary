import { useIsFocused } from '@react-navigation/native';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform } from 'react-native';

import type { VoiceInputControls } from '@/components/voice-input-button';
import { COMPANION_VOICE_KEY } from '@/features/mascot/companion-gesture';
import { SimpleChatSettings } from '@/components/simple-chat-settings';
import { CompanionSlot } from '@/features/mascot/companion-slot';

// Both entry points use the same microphone: its transcript only edits the current draft.
export function useIosAgentOwlComposerVoice() {
  const nativeVoiceControlsRef = useRef<VoiceInputControls>(null);
  const [voiceListening, onNativeVoiceListeningChange] = useState(false);
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) onNativeVoiceListeningChange(false);
  }, [focused]);
  return { nativeVoiceControlsRef, onNativeVoiceListeningChange, voiceListening };
}

// Keep the panel in this chat, on the same native modal as general settings.
export function IosAgentOwl({ children, surface, blocked = false, busy, foregroundColor, composerVoice }: {
  children: ReactNode;
  surface: 'agent-cloud' | 'agent-computer';
  blocked?: boolean;
  busy: boolean;
  foregroundColor: string;
  composerVoice: ReturnType<typeof useIosAgentOwlComposerVoice>;
}) {
  const [settings, setSettings] = useState<'owl' | 'general' | null>(null);
  const [settingsClosing, setSettingsClosing] = useState(false);
  const focused = useIsFocused();
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios' || !focused) return;
    let current = true;
    setVoiceEnabled(false);
    void SecureStore.getItemAsync(COMPANION_VOICE_KEY).then(value => {
      if (current) setVoiceEnabled(value === 'true');
    }).catch(() => { if (current) setVoiceEnabled(false); });
    return () => { current = false; };
  }, [focused]);

  if (Platform.OS !== 'ios') {
    return surface === 'agent-cloud'
      ? <CompanionSlot surface={surface} blocked={blocked} busy={busy} foregroundColor={foregroundColor}>{children}</CompanionSlot>
      : <>{children}</>;
  }
  return <>
    <CompanionSlot surface={surface} blocked={blocked} interactionBlocked={settings !== null} busy={busy}
      foregroundColor={foregroundColor} voiceListening={focused && composerVoice.voiceListening}
      onVoiceShortcut={focused && voiceEnabled && !blocked && settings === null
        ? () => { void composerVoice.nativeVoiceControlsRef.current?.toggle(); } : undefined}
      onOpenSettings={() => { Keyboard.dismiss(); setSettings('owl'); }}>
      {children}
    </CompanionSlot>
    {settings !== null ? <SimpleChatSettings visible={!settingsClosing} startAtCompanion={settings === 'owl'}
      onOpenGeneral={() => setSettings('general')}
      onClose={() => setSettingsClosing(true)}
      onDismiss={() => { setSettings(null); setSettingsClosing(false); }} /> : null}
  </>;
}
