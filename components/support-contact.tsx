import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import * as Clipboard from 'expo-clipboard';

const SUPPORT_EMAIL = 'mail@ssv.asia';
const SUPPORT_MAILTO = 'mailto:mail@ssv.asia?subject=Expert%20AI%20Support';

export function SupportContact({ testID, textColor, mutedColor, rowStyle, fontFamily }: {
  testID: string;
  textColor: string;
  mutedColor: string;
  rowStyle?: StyleProp<ViewStyle>;
  fontFamily?: string;
}) {
  const [status, setStatus] = useState('');
  const openMail = async () => {
    setStatus('');
    try {
      // Do not include account identifiers or transcripts in the draft.
      await Linking.openURL(SUPPORT_MAILTO);
    } catch {
      setStatus('Could not open an email app. Copy the address to contact us.');
    }
  };
  const copyAddress = async () => {
    try {
      if (!await Clipboard.setStringAsync(SUPPORT_EMAIL)) throw new Error('Clipboard unavailable');
      setStatus('Email address copied.');
    } catch {
      setStatus('Could not copy. You can select the email address instead.');
    }
  };
  return (
    <View testID={testID} style={styles.contact}>
      <Pressable testID={testID + '-email'} accessibilityRole="link" onPress={openMail}
        style={[rowStyle, styles.emailAction]}>
        <Text style={[styles.emailLabel, { color: textColor, fontFamily }]}>Email support</Text>
      </Pressable>
      <View style={styles.addressRow}>
        <Text selectable style={[styles.detail, { color: mutedColor, fontFamily }]}>{SUPPORT_EMAIL}</Text>
        <Pressable testID={testID + '-copy'} accessibilityRole="button" accessibilityLabel="Copy support email address"
          onPress={copyAddress} style={styles.copyAction}>
          <Text style={[styles.detail, styles.copyLabel, { color: textColor, fontFamily }]}>Copy address</Text>
        </Pressable>
      </View>
      {status ? <Text accessibilityLiveRegion="polite" style={[styles.detail, { color: mutedColor, fontFamily }]}>{status}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  contact: { marginTop: 8 },
  emailAction: { minHeight: 44, justifyContent: 'center' },
  emailLabel: { fontSize: 14, fontWeight: '600' },
  addressRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'center' },
  copyAction: { minHeight: 44, paddingHorizontal: 4, justifyContent: 'center' },
  detail: { fontSize: 13, lineHeight: 18 },
  copyLabel: { textDecorationLine: 'underline' },
});
