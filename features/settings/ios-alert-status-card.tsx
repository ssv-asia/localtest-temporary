import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, Text, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useAppSettingsStore } from '@/features/settings/store';
import { iosAlertStatus, type IosAlertPermission } from './ios-alert-status';

async function readPermission(): Promise<IosAlertPermission> {
  try {
    const status = await Notifications.getPermissionsAsync();
    const ios = status.ios?.status;
    if (ios === Notifications.IosAuthorizationStatus.PROVISIONAL || ios === Notifications.IosAuthorizationStatus.EPHEMERAL) return 'limited';
    if (status.granted) return 'allowed';
    if (status.status === 'undetermined') return 'not-requested';
    return 'blocked';
  } catch { return 'check-unavailable'; }
}

export function IosAlertStatus({ visible, colors }: {
  visible: boolean; colors: { text: string; textSecondary: string; accent: string };
}) {
  const enabled = useAppSettingsStore(s => s.pushNotifications);
  const loaded = useAppSettingsStore(s => s.loaded);
  const [permission, setPermission] = useState<IosAlertPermission | null>(null);
  const scope = useRef(0);
  useEffect(() => {
    const id = ++scope.current;
    setPermission(null);
    if (!visible || !loaded || !enabled) return;
    const read = async () => {
      const result = await readPermission();
      if (scope.current === id) setPermission(result);
    };
    void read();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void read(); });
    return () => { ++scope.current; sub.remove(); };
  }, [visible, loaded, enabled]);
  if (!visible || !loaded) return null;
  return <View style={{ gap: 4, marginBottom: 12 }}>
    <Text accessibilityRole="header" style={{ color: colors.text, fontWeight: '600' }}>Task result alerts</Text>
    <Text style={{ color: colors.textSecondary }}>{iosAlertStatus(enabled, permission)}</Text>
    <Text style={{ color: colors.textSecondary }}>A reminder on this iPhone is separate from an alert sent when a task finishes.</Text>
    {enabled && permission === 'blocked' ? <Pressable accessibilityRole="link"
      onPress={() => { void Linking.openSettings().catch(() => {}); }} style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ color: colors.accent }}>Open iPhone Settings</Text>
    </Pressable> : null}
  </View>;
}
