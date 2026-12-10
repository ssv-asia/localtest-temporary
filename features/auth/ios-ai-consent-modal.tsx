import { useEffect, useState } from 'react';
import { ActivityIndicator, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Fonts } from '@/constants/theme';
import type { ProposedConsentReceipt } from './ios-review-contract-proposal';
import { openExternalUrl } from '@/lib/open-external-url';

type Props = { visible: boolean; isDark: boolean; purpose?: 'photo'; primaryColors?: { accent: string; onTint: string }; receipt: ProposedConsentReceipt | null; busy: boolean;
  error: string | null; offline?: boolean; pending?: boolean; information?: string; cloudCheckIn: boolean; onCloudCheckIn: (enabled: boolean) => void; onAccept: () => void; onWithdraw: () => void; onRetry?: () => void; onClose: () => void; onReauthenticate?: () => void; onDismiss?: () => void };

export function IosAiConsentModal({ visible, isDark, purpose, primaryColors, receipt, busy, error, offline, pending, information, cloudCheckIn, onCloudCheckIn,
  onAccept, onWithdraw, onRetry, onClose, onReauthenticate, onDismiss }: Props) {
  const colors = Colors[isDark ? 'dark' : 'light'];
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const maxCardHeight = Math.max(0, height - insets.top - insets.bottom - 24);
  const [expandedVersion, setExpandedVersion] = useState<string | null>(null);
  const detailsOpen = !!receipt && expandedVersion === receipt.policyVersion;
  const usesOpenRouter = receipt?.recipients.some(({ name }) => name === 'OpenRouter') === true;
  useEffect(() => {
    if (visible) Keyboard.dismiss();
    else setExpandedVersion(null);
  }, [visible]);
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
      <View style={[styles.overlay, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
        <View accessibilityViewIsModal style={[styles.card, { backgroundColor: colors.background, maxHeight: maxCardHeight }]}>
          <ScrollView testID="ios-consent-scroll-content" style={styles.scroll} contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{purpose === 'photo' ? 'AI photo sharing' : 'AI data sharing'}</Text>
            <Text style={{ color: colors.text }}>{purpose === 'photo'
              ? 'Choose whether to share photos you explicitly attach and send. Your existing text-chat permission does not change if you decline.'
              : 'Choose whether to turn on cloud AI. You can keep using local notes either way.'}</Text>
            {receipt ? <>
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>What’s shared</Text>
              <Text style={{ color: colors.text }}>{purpose === 'photo'
                ? 'If you allow this, the photo you choose, the message you send with it, and relevant chat history go to the Expert AI Gateway and OpenRouter so the AI can analyze the photo. Nothing is sent by choosing Allow here.'
                : "When you send a message to cloud AI, your message and relevant chat history are shared to generate a reply. This can include personal information you've entered in the chat."}</Text>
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
              {purpose !== 'photo' && receipt.cloudArchiveCheckIn ? <View style={styles.checkIn}>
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
            </> : null}
          </ScrollView>
          <View testID="ios-consent-pinned-actions" style={[styles.footer, { borderColor: colors.border }]}>
            {receipt ? (purpose === 'photo'
              ? (!receipt.accepted && !offline ? action('Allow AI photo sharing', onAccept, busy, true, true) : null)
              : offline ? (pending ? action('Cancel saved choice', onWithdraw, busy, true)
                : !receipt.accepted ? action('Allow when online', onAccept, busy, true, true) : null)
                : receipt.accepted ? action('Withdraw permission', onWithdraw, busy, true) : action('Allow AI data sharing and start using AI', onAccept, busy, true, true))
              : error || information ? (onReauthenticate ? action('Sign in again', onReauthenticate) : onRetry ? action('Try again', onRetry) : null) : null}
            {action(receipt?.accepted ? 'Done'
              : pending || (error && !onRetry && !onReauthenticate) ? 'Close' : purpose === 'photo' ? 'Not now'
              : receipt ? 'Not now, continue with notes only' : 'Keep AI off', onClose)}
          </View>
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', paddingHorizontal: 16 },
  card: { alignSelf: 'center', width: '100%', maxWidth: 520, borderRadius: 16, overflow: 'hidden' },
  scroll: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  content: { padding: 16, gap: 12 },
  footer: { flexShrink: 0, paddingHorizontal: 14, paddingVertical: 12, gap: 8, borderTopWidth: StyleSheet.hairlineWidth },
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
