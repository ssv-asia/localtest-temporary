import { useRef, useState } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { googleWebSearchUrl } from './google-web-search';

type SearchColors = {
  sheetBackground: string;
  text: string;
  textSecondary: string;
  buttonBackground: string;
  border: string;
  accent: string;
  onTint?: string;
};

export function GoogleWebSearchSheet({ colors, onClose }: { colors: SearchColors; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [opening, setOpening] = useState(false);
  const busy = useRef(false);
  const input = useRef<TextInput>(null);
  const url = googleWebSearchUrl(query);

  const submit = async () => {
    if (!url || busy.current) return;
    busy.current = true;
    setOpening(true);
    Keyboard.dismiss();
    try {
      await Linking.openURL(url);
      onClose();
    } catch {
      Alert.alert('Unable to open Google', 'Please try again.');
    } finally {
      busy.current = false;
      setOpening(false);
    }
  };

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}
      onShow={() => input.current?.focus()}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close Google search" onPress={onClose} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.sheetBackground, borderColor: colors.border }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Search on Google</Text>
          <Text style={{ color: colors.textSecondary }}>Opens Google in your browser.</Text>
          <TextInput ref={input} testID="google-web-search-query" accessibilityLabel="Google search query"
            autoCapitalize="none" autoCorrect={false} returnKeyType="search" maxLength={160}
            value={query} onChangeText={setQuery} placeholder="What do you want to find?"
            placeholderTextColor={colors.textSecondary} onSubmitEditing={() => void submit()}
            style={[styles.input, { color: colors.text, backgroundColor: colors.buttonBackground }]} />
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={onClose} style={styles.action}>
              <Text style={{ color: colors.text }}>Cancel</Text>
            </Pressable>
            <Pressable accessibilityRole="button" testID="google-web-search-submit" disabled={!url || opening}
              onPress={() => void submit()} style={[styles.action, { backgroundColor: colors.accent, opacity: !url || opening ? 0.5 : 1 }]}>
              <Text style={{ color: colors.onTint ?? '#fff', fontWeight: '600' }}>Search</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { width: '100%', maxWidth: 420, borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 18, gap: 12 },
  title: { fontSize: 20, fontWeight: '600' },
  input: { minHeight: 46, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, fontSize: 16 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
  action: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 10, paddingHorizontal: 14 },
});
