import { Text, View } from 'react-native';
import type { OpenUiCard } from './contract';

export function NativeOpenUiCard({ card, isDark }: { card: OpenUiCard; isDark: boolean }) {
  const foreground = isDark ? '#F2EBF7' : '#261B31';
  const secondary = isDark ? '#D6C8DF' : '#554563';
  return (
    <View style={{
      marginTop: 10, borderRadius: 16, borderWidth: 1, padding: 14, gap: 9,
      backgroundColor: isDark ? '#251D30' : '#FAF6FD',
      borderColor: isDark ? '#59466A' : '#D7C5E5',
    }}>
      <Text accessibilityRole="header" selectable style={{ color: foreground, fontWeight: '700', fontSize: 17 }}>
        {card.title}
      </Text>
      {card.subtitle ? <Text selectable style={{ color: secondary, fontSize: 14 }}>{card.subtitle}</Text> : null}
      {card.rows.map((row, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
          <Text importantForAccessibility="no" style={{ color: secondary }}>•</Text>
          <Text selectable style={{ color: foreground, fontSize: 15, flex: 1 }}>{row}</Text>
        </View>
      ))}
    </View>
  );
}
