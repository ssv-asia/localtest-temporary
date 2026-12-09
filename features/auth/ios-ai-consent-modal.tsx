import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Colors, Fonts } from '@/constants/theme';
import type { ProposedConsentReceipt } from './ios-review-contract-proposal';
import { openExternalUrl } from '@/lib/open-external-url';

type Props = { visible: boolean; isDark: boolean; receipt: ProposedConsentReceipt | null; busy: boolean;
  error: string | null; offline?: boolean; pending?: boolean; information?: string; cloudCheckIn: boolean; onCloudCheckIn: (enabled: boolean) => void; onAccept: () => void; onWithdraw: () => void; onRetry?: () => void; onClose: () => void; onReauthenticate?: () => void; onDismiss?: () => void };

export function IosAiConsentModal({ visible, isDark, receipt, busy, error, offline, pending, information, cloudCheckIn, onCloudCheckIn,
  onAccept, onWithdraw, onRetry, onClose, onReauthenticate, onDismiss }: Props) {
  const colors = Colors[isDark ? 'dark' : 'light'];
  const action = (label: string, handler: () => void, disabled = busy) => (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
      onPress={handler} style={[styles.action, { borderColor: colors.border, opacity: disabled ? 0.5 : 1 }]}>
      <Text style={{ color: colors.text, fontFamily: Fonts.sansSemiBold }}>{label}</Text>
    </Pressable>
  );
  return (
    <Modal visible={visible} transparent animationType="fade" onDismiss={onDismiss} onRequestClose={busy ? () => {} : onClose}>
      <View style={styles.overlay}>
        <View accessibilityViewIsModal style={[styles.card, { backgroundColor: colors.background }]}>
          <ScrollView contentContainerStyle={styles.content}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>AI data sharing</Text>
            <Text style={{ color: colors.text }}>
              {receipt?.recipients.some(({ name }) => name === 'OpenRouter')
                ? 'Expert AI uses OpenRouter to route AI requests to the providers listed below. '
                : receipt ? 'Expert AI uses the services listed below to process AI requests. ' : ''}
              Your draft stays here until you send it. Local notes are available without sharing.
            </Text>
            {busy ? <ActivityIndicator accessibilityLabel="Checking AI data settings" /> : null}
            {information ? <Text accessibilityLiveRegion="polite" style={{ color: colors.text }}>{information}</Text> : null}
            {error ? <Text accessibilityRole="alert" style={{ color: colors.text }}>{error}</Text> : null}
            {receipt ? <>
              <Text style={{ color: colors.text }}>Data used when relevant to a request:</Text>
              {receipt.categories.map((category, i) => <Text style={{ color: colors.text }} key={i}>{'• '}{category}</Text>)}
              <Text style={{ color: colors.text }}>Who receives it and why:</Text>
              {receipt.recipients.map(({ name, purpose }, i) => <Text style={{ color: colors.text }} key={i}>
                <Text style={{ fontWeight: '600' }}>{name}: </Text>{purpose}
              </Text>)}
              <Pressable accessibilityRole="link" style={styles.action} onPress={() => void openExternalUrl(receipt.policyUrl, 'Privacy Policy')}>
                <Text style={{ color: colors.text, textDecorationLine: 'underline' }}>Privacy Policy</Text>
              </Pressable>
              {receipt.cloudArchiveCheckIn ? <View style={styles.checkIn}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '600' }}>Automatic Cloud check-ins</Text>
                  <Text style={{ color: colors.text }}>When you open Agent Cloud, it can read linked archive names and file lists to suggest a next step. It runs an AI turn and can count toward plan usage.</Text>
                </View>
                <Switch accessibilityLabel="Automatic Cloud check-ins" disabled={busy}
                  value={cloudCheckIn} onValueChange={onCloudCheckIn} />
              </View> : null}
              {offline ? (pending ? action('Cancel saved choice', onWithdraw)
                : !receipt.accepted ? action('Allow when online', onAccept) : null)
                : receipt.accepted ? action('Withdraw permission', onWithdraw) : action('Allow AI data sharing', onAccept)}
            </> : error || information ? (onReauthenticate ? action('Sign in again', onReauthenticate) : onRetry ? action('Try again', onRetry) : null) : null}
            {action(receipt?.accepted ? 'Done' : error && !onRetry && !onReauthenticate ? 'Close' : 'Not now', onClose)}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  card: { alignSelf: 'center', width: '100%', maxWidth: 520, maxHeight: '85%', borderRadius: 16 },
  content: { padding: 18, gap: 12 },
  title: { fontFamily: Fonts.sansSemiBold, fontSize: 19 },
  checkIn: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  action: { minHeight: 44, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12, paddingVertical: 6, justifyContent: 'center' },
});
