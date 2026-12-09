import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Colors, Fonts } from '@/constants/theme';
import type { ProposedConsentReceipt } from './ios-review-contract-proposal';
import { openExternalUrl } from '@/lib/open-external-url';

type Props = { visible: boolean; isDark: boolean; primaryColors?: { accent: string; onTint: string }; receipt: ProposedConsentReceipt | null; busy: boolean;
  error: string | null; offline?: boolean; pending?: boolean; information?: string; cloudCheckIn: boolean; onCloudCheckIn: (enabled: boolean) => void; onAccept: () => void; onWithdraw: () => void; onRetry?: () => void; onClose: () => void; onReauthenticate?: () => void; onDismiss?: () => void };

export function IosAiConsentModal({ visible, isDark, primaryColors, receipt, busy, error, offline, pending, information, cloudCheckIn, onCloudCheckIn,
  onAccept, onWithdraw, onRetry, onClose, onReauthenticate, onDismiss }: Props) {
  const colors = Colors[isDark ? 'dark' : 'light'];
  const [expandedVersion, setExpandedVersion] = useState<string | null>(null);
  const detailsOpen = !!receipt && expandedVersion === receipt.policyVersion;
  const usesOpenRouter = receipt?.recipients.some(({ name }) => name === 'OpenRouter') === true;
  useEffect(() => { if (!visible) setExpandedVersion(null); }, [visible]);
  const primaryFill = primaryColors?.accent ?? colors.tint;
  const primaryLabel = primaryColors?.onTint ?? colors.background;
  const action = (label: string, handler: () => void, disabled = busy, showProgress = false, primary = false) => (
    <Pressable testID={primary ? "ios-consent-primary-action" : undefined} accessibilityRole="button" accessibilityState={{ disabled, busy: showProgress && busy }} disabled={disabled}
      onPress={handler} style={[styles.action, showProgress && styles.loading, { borderColor: primary ? primaryFill : colors.borderStrong, backgroundColor: primary ? primaryFill : "transparent", opacity: disabled ? (showProgress && busy ? 0.8 : 0.5) : 1 }]}>
      <Text style={[{ color: primary ? primaryLabel : colors.text, fontFamily: primary ? Fonts.sansSemiBold : Fonts.sans }, showProgress && styles.actionLabel]}>{label}</Text>
      {showProgress ? <View style={styles.spinnerSlot}>{busy ? <ActivityIndicator color={primary ? primaryLabel : colors.text} testID="ios-consent-action-spinner" /> : null}</View> : null}
    </Pressable>
  );
  return (
    <Modal visible={visible} transparent animationType="fade" onDismiss={onDismiss} onRequestClose={busy ? () => {} : onClose}>
      <View style={styles.overlay}>
        <View accessibilityViewIsModal style={[styles.card, { backgroundColor: colors.background }]}>
          <ScrollView contentContainerStyle={styles.content}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>AI data sharing</Text>
            <Text style={{ color: colors.text }}>Choose whether to turn on cloud AI. You can keep using local notes either way.</Text>
            {receipt ? <>
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>What’s shared</Text>
              <Text style={{ color: colors.text }}>When you send a message to cloud AI, your message and relevant chat history are shared to generate a reply. This can include personal information you’ve entered in the chat.</Text>
              {receipt.categories.filter(category => category !== 'Chat messages and conversation context').map((category, i) =>
                <Text style={{ color: colors.text }} key={i}>{category}</Text>)}
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>How it works</Text>
              <Text style={{ color: colors.text }}>{usesOpenRouter
                ? 'The Expert AI Gateway sends your request to OpenRouter. The reply comes back through the Expert AI Gateway to the app.'
                : 'The Expert AI Gateway sends your request to the AI services in the details below. The reply comes back through the Expert AI Gateway to the app.'}</Text>
              <Text style={{ color: colors.text }}>Allowing AI data sharing saves your choice without sending your draft. If you choose not to allow it, your draft stays here and {usesOpenRouter ? 'nothing is sent to OpenRouter.' : 'nothing is sent to these AI services.'}</Text>
            </> : null}
            {busy && !receipt ? <View style={styles.loading} testID="ios-consent-checking">
              <ActivityIndicator color={colors.text} />
              <Text accessibilityLiveRegion="polite" style={{ color: colors.text }}>Checking AI data settings…</Text>
            </View> : null}
            {information ? <Text accessibilityLiveRegion="polite" style={{ color: colors.text }}>{information}</Text> : null}
            {error ? <Text accessibilityRole="alert" style={{ color: colors.text }}>{error}</Text> : null}
            {receipt ? <>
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
              <Pressable testID="ios-consent-processor-details" accessibilityRole="button"
                accessibilityLabel="Who processes my data?" accessibilityState={{ expanded: detailsOpen }}
                accessibilityHint="Shows each service that may receive your data and why"
                onPress={() => setExpandedVersion(detailsOpen ? null : receipt.policyVersion)}
                style={[styles.action, styles.details, { borderColor: colors.border }]}>
                <Text style={{ color: colors.text, fontFamily: Fonts.sansSemiBold, flexShrink: 1 }}>Who processes my data?</Text>
                <Text accessible={false} accessibilityElementsHidden style={{ color: colors.text }}>{detailsOpen ? '−' : '+'}</Text>
              </Pressable>
              {detailsOpen ? <View style={styles.dataList} testID="ios-consent-processor-list">
                {receipt.recipients.map(({ name, purpose }, i) => <Text style={{ color: colors.text }} key={i}>
                  <Text style={{ fontFamily: Fonts.sansSemiBold }}>{name}: </Text>{purpose}
                </Text>)}
              </View> : null}
              {offline ? (pending ? action('Cancel saved choice', onWithdraw, busy, true)
                : !receipt.accepted ? action('Allow when online', onAccept, busy, true, true) : null)
                : receipt.accepted ? action('Withdraw permission', onWithdraw, busy, true) : action('Allow AI data sharing and start using AI', onAccept, busy, true, true)}
            </> : error || information ? (onReauthenticate ? action('Sign in again', onReauthenticate) : onRetry ? action('Try again', onRetry) : null) : null}
            {action(receipt?.accepted ? 'Done'
              : pending || (error && !onRetry && !onReauthenticate) ? 'Close' : receipt ? 'Not now, continue with notes only' : 'Keep AI off', onClose)}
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
  sectionTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 15 },
  dataList: { gap: 5 },
  details: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  loading: { flexDirection: "row", alignItems: "center", gap: 10 },
  spinnerSlot: { width: 24, alignItems: "center" },
  actionLabel: { flex: 1 },
  checkIn: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  action: { minHeight: 44, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12, paddingVertical: 6, justifyContent: 'center' },
});
