import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { openExternalUrl } from '@/lib/open-external-url';

export const APPLE_SUBSCRIPTIONS_URL = 'https://apps.apple.com/account/subscriptions';

type Action = { onSignOut: () => void; onDeleteConfirmed: () => void; pending?: boolean;
  textColor: string; destructiveColor: string; borderColor: string };

/**
 * Staged UI: do not mount until the verified Gateway deletion contract and
 * client account cleanup are integrated. This component never calls a delete
 * API or promises completion.
 */
export function IosAccountManagementActions({ onSignOut, onDeleteConfirmed, pending = false,
  textColor, destructiveColor, borderColor }: Action) {
  function askToDelete() {
    if (pending) return;
    Alert.alert('Delete Account?', 'This starts permanent deletion of your Expert AI account. Apple subscriptions are managed separately in the App Store.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete Account', style: 'destructive', onPress: onDeleteConfirmed },
    ]);
  }
  return (
    <View style={[styles.group, { borderColor }]}>
      <Pressable accessibilityRole="button" testID="ios-account-sign-out" onPress={onSignOut} disabled={pending} style={styles.action}>
        <Text style={{ color: textColor }}>Sign Out</Text>
      </Pressable>
      <Pressable accessibilityRole="button" testID="ios-account-delete" onPress={askToDelete} disabled={pending} style={styles.action}>
        <Text style={{ color: destructiveColor }}>Delete Account</Text>
      </Pressable>
      <Pressable accessibilityRole="link" testID="ios-account-manage-apple-subscriptions"
        onPress={() => void openExternalUrl(APPLE_SUBSCRIPTIONS_URL, 'Apple Subscriptions')} style={styles.action}>
        <Text style={{ color: textColor }}>Manage Apple Subscription</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { borderTopWidth: StyleSheet.hairlineWidth },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
});
