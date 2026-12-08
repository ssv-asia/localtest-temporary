import { Pressable, StyleSheet, Text, View } from 'react-native';
import { openExternalUrl } from '@/lib/open-external-url';

const TERMS = 'https://ssv.asia/terms-and-conditions/';
const PRIVACY = 'https://ssv.asia/privacy-policy/';

type Props = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  colors: { accent: string; border: string; text: string; textSecondary: string; onTint: string };
  disabled?: boolean;
};

export function IosAccountTerms({ checked, onChange, colors, disabled = false }: Props) {
  const agreement = 'I’m 18 or older and agree to the Terms and Privacy Policy.';
  return (
    <View style={styles.block}>
      <Pressable accessibilityRole="checkbox" accessibilityLabel={agreement}
        accessibilityState={{ checked, disabled }} disabled={disabled}
        onPress={() => onChange(!checked)} style={styles.row}>
        <View style={[styles.box, { borderColor: checked ? colors.accent : colors.border,
          backgroundColor: checked ? colors.accent : 'transparent' }]}>
          {checked ? <Text style={{ color: colors.onTint }}>✓</Text> : null}
        </View>
        <Text style={[styles.copy, { color: colors.textSecondary }]}>{agreement}</Text>
      </Pressable>
      <View style={styles.links}>
        <Pressable accessibilityRole="link" onPress={() => void openExternalUrl(TERMS, 'Terms & Conditions')} style={styles.link}>
          <Text style={[styles.linkText, { color: colors.text }]}>Terms &amp; Conditions</Text>
        </Pressable>
        <Pressable accessibilityRole="link" onPress={() => void openExternalUrl(PRIVACY, 'Privacy Policy')} style={styles.link}>
          <Text style={[styles.linkText, { color: colors.text }]}>Privacy Policy</Text>
        </Pressable>
      </View>
      {!checked ? <Text accessibilityLiveRegion="polite" style={[styles.copy, { color: colors.textSecondary }]}>
        Check the box to continue.
      </Text> : null}
    </View>
  );
}
const styles = StyleSheet.create({
  block: { marginTop: 8 },
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  box: { width: 22, height: 22, borderRadius: 5, borderWidth: 1, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  copy: { fontSize: 12, flexShrink: 1 },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 12, textDecorationLine: 'underline' },
});
