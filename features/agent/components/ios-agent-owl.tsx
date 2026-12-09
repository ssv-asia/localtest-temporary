import { useState, type ReactNode } from 'react';
import { Keyboard, Platform } from 'react-native';

import { SimpleChatSettings } from '@/components/simple-chat-settings';
import { CompanionSlot } from '@/features/mascot/companion-slot';

// Keep the panel in this chat, on the same native modal as general settings.
export function IosAgentOwl({ children, surface, blocked = false, busy, foregroundColor }: {
  children: ReactNode;
  surface: 'agent-cloud' | 'agent-computer';
  blocked?: boolean;
  busy: boolean;
  foregroundColor: string;
}) {
  const [settings, setSettings] = useState<'owl' | 'general' | null>(null);
  if (Platform.OS !== 'ios') {
    return surface === 'agent-cloud'
      ? <CompanionSlot surface={surface} blocked={blocked} busy={busy} foregroundColor={foregroundColor}>{children}</CompanionSlot>
      : <>{children}</>;
  }
  return <>
    <CompanionSlot surface={surface} blocked={blocked || settings !== null} busy={busy}
      foregroundColor={foregroundColor} onOpenSettings={() => { Keyboard.dismiss(); setSettings('owl'); }}>
      {children}
    </CompanionSlot>
    {settings !== null ? <SimpleChatSettings visible startAtCompanion={settings === 'owl'}
      onOpenGeneral={() => setSettings('general')} onClose={() => setSettings(null)} /> : null}
  </>;
}
