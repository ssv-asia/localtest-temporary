import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useAppSettingsStore } from '@/features/settings/store';
import { NotificationsService } from '@/lib/notifications-service';
import { parseCheckInTime, readIosCheckIn, saveIosCheckIn, type CheckInConfig } from './ios-check-in';

type Palette = { text: string; textSecondary: string; surfaceRaised: string; border: string; accent: string };
export function IosCheckInSettings({ visible, colors }: { visible: boolean; colors: Palette }) {
  const [config, setConfig] = useState<CheckInConfig | null>(null);
  const [hour, setHour] = useState('');
  const [minute, setMinute] = useState('');
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsSettings, setNeedsSettings] = useState(false);
  const locked = useRef(false);
  const pushEnabled = useAppSettingsStore((s) => s.pushNotifications);

  useEffect(() => {
    if (!visible) return;
    let current = true;
    const permission = async () => {
      const granted = await NotificationsService.hasPermission();
      if (current) setAllowed(granted);
    };
    void readIosCheckIn().then((saved) => {
      if (!current) return;
      setConfig(saved);
      setHour(String(saved.hour).padStart(2, '0'));
      setMinute(String(saved.minute).padStart(2, '0'));
      setMessage('');
    }).catch(() => { if (current) setMessage('Could not read the reminder settings. Close and reopen Settings to retry.'); });
    void permission();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') void permission(); });
    return () => { current = false; sub.remove(); };
  }, [visible]);
  const time = parseCheckInTime(hour, minute);
  const save = async (enabled: boolean) => {
    if (!config || (enabled && !time) || locked.current) return;
    locked.current = true;
    setBusy(true);
    setNeedsSettings(false);
    setMessage('');
    try {
      const result = await saveIosCheckIn({ ...(enabled && time ? time : config), enabled });
      if (result.ok) {
        setConfig(result.config);
        setHour(String(result.config.hour).padStart(2, '0'));
        setMinute(String(result.config.minute).padStart(2, '0'));
        if (enabled) setAllowed(true);
        setMessage(enabled ? 'Reminder saved on this iPhone.' : 'Daily Note reminder turned off.');
      } else {
        setNeedsSettings(result.reason === 'permission');
        if (result.reason === 'permission') setAllowed(false);
        setMessage(result.reason === 'permission'
          ? 'iPhone notifications are off. Allow notifications in iPhone Settings and try again.'
          : result.reason === 'app-disabled'
            ? 'Turn on Push Notifications in Expert AI Settings first.'
            : 'Could not save the reminder. Your previous preference was kept.');
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  // Keep existing personal reminders editable; new users can opt into Helpful Tips instead.
  if (!config?.enabled) return null;

  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surfaceRaised }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Daily Note check-in</Text>
      <Text style={{ color: colors.textSecondary }}>A daily reminder at a time you choose. Tap it to open today’s note.</Text>
      {config?.enabled ? <Text style={{ color: colors.textSecondary }}>
        {!pushEnabled || allowed === false ? 'Saved but paused. Turn on Expert AI notifications to resume.' : 'Saved daily time: ' + String(config.hour).padStart(2, '0') + ':' + String(config.minute).padStart(2, '0')}
      </Text> : null}
      {config ? <>
        <Text style={{ color: colors.textSecondary }}>Time on this device (24-hour)</Text>
        <View style={styles.row}>
          <TextInput accessibilityLabel="Check-in hour, zero to twenty-three" placeholder="HH" placeholderTextColor={colors.textSecondary}
            style={[styles.input, { color: colors.text, borderColor: colors.border }]} value={hour}
            onChangeText={(text) => setHour(text.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" editable={!busy} maxLength={2} />
          <Text style={{ color: colors.text }}>:</Text>
          <TextInput accessibilityLabel="Check-in minute, zero to fifty-nine" placeholder="MM" placeholderTextColor={colors.textSecondary}
            style={[styles.input, { color: colors.text, borderColor: colors.border }]} value={minute}
            onChangeText={(text) => setMinute(text.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" editable={!busy} maxLength={2} />
        </View>
        <View style={styles.row}>
          <Pressable accessibilityRole="button" disabled={busy || !time}
            accessibilityState={{ busy, disabled: busy || !time }} onPress={() => { void save(true); }}
            style={[styles.action, { opacity: busy || !time ? 0.45 : 1 }]}>
            <Text style={{ color: colors.accent }}>{config.enabled ? 'Save reminder time' : 'Save & enable reminder'}</Text>
          </Pressable>
          {config.enabled ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => { void save(false); }} style={styles.action}>
            <Text style={{ color: colors.text }}>Turn off</Text>
          </Pressable> : null}
        </View>
      </> : null}
      {message ? <Text accessibilityRole="alert" style={{ color: colors.textSecondary }}>{message}</Text> : null}
      {needsSettings ? <Pressable onPress={() => { void Linking.openSettings().catch(() => {}); }} accessibilityRole="link" style={styles.action}>
        <Text style={{ color: colors.accent }}>Open iPhone Settings</Text>
      </Pressable> : null}
    </View>
  );
}
const styles = StyleSheet.create({
  card: { marginTop: 12, borderRadius: 12, padding: 12, borderWidth: StyleSheet.hairlineWidth, gap: 8 },
  title: { fontWeight: '600', fontSize: 15 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10 },
  input: { minWidth: 52, minHeight: 44, paddingHorizontal: 8, borderWidth: 1, borderRadius: 8, textAlign: 'center' },
  action: { minHeight: 44, justifyContent: 'center' },
});
