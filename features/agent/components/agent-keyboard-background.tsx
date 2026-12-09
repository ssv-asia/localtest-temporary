import type { ReactNode } from 'react';
import { Keyboard, Platform, Pressable } from 'react-native';

// An empty agent pane is not a ScrollView, so native scroll responder keyboard
// dismissal cannot handle it. This wraps only informational, non-action content.
export function AgentKeyboardBackground({ children }: {children: ReactNode}) {
  if (Platform.OS !== 'ios') return <>{children}</>;
  return <Pressable accessible={false} style={{ flex: 1 }} onPress={Keyboard.dismiss}>{children}</Pressable>;
}
