import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { FolderOpen, MessageSquare } from 'lucide-react-native';

import { Fonts } from '@/constants/theme';
import { agentThemeColors } from '@/features/agent/agent-colors';
import { useThemeStore } from '@/lib/theme-store';

export function AgentChatHome({
  runtime,
  connectionLabel,
  compact = false,
  onOpenArchives,
  onOpenHistory,
}: {
  runtime: 'computer' | 'cloud';
  connectionLabel: string;
  compact?: boolean;
  onOpenArchives?: () => void;
  onOpenHistory?: () => void;
}) {
  useThemeStore((s) => s.settings);
  const themeState = useThemeStore.getState();
  const colors = agentThemeColors(themeState.getColors(), themeState.settings.preset);
  const ready = runtime === 'cloud' ? connectionLabel.startsWith('Gateway ready') : connectionLabel === 'Computer ready' || connectionLabel === 'Connected · start a chat';

  const Capability = ({ icon: Icon, label, onPress }: { icon: typeof FolderOpen; label: string; onPress?: () => void }) => {
    const style = [styles.capability, { backgroundColor: colors.surfaceRaised, borderColor: colors.border }];
    const content = <><Icon size={13} color={colors.accent} /><Text style={[styles.capabilityText, { color: colors.textSecondary }]}>{label}</Text></>;
    return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={[style, styles.capabilityAction]}>{content}</Pressable> : <View style={style}>{content}</View>;
  };

  return (
    <View style={[styles.hero, compact && styles.compactHero]}>
      <Image source={require('@/assets/images/expert-ai-owl-transparent.png')} style={compact ? styles.compactMark : styles.heroMark} resizeMode="contain" accessibilityLabel="Expert AI owl" />
      {!compact && <Text style={[styles.eyebrow, { color: colors.accent }]}>EXPERT AI AGENT</Text>}
      <Text accessibilityRole="header" style={[styles.heroTitle, compact && styles.compactTitle, { color: colors.text }]}>
        What should your {runtime === 'cloud' ? 'cloud agent' : 'computer'} do?
      </Text>
      {!compact && <>
      <Text style={[styles.heroBody, { color: colors.textSecondary }]}>
        {runtime === 'cloud'
          ? 'Work with your archives, research, and notes. Tell the agent what you need; it is ready whenever you are.'
          : 'Work with files, research, and code on your paired computer. Tell the agent what you need; you can follow along here.'}
      </Text>
      <View style={styles.heroCapabilities}>
        <Capability icon={FolderOpen} label={runtime === "cloud" ? "Manage archives" : "Work with files"} onPress={onOpenArchives} />
        <Capability icon={MessageSquare} label={onOpenHistory ? "Open conversations" : "Keep the conversation"} onPress={onOpenHistory} />
      </View>
      <Text accessibilityLiveRegion="polite" style={[styles.connectionStatus, { color: ready ? colors.successColor : colors.textSecondary }]}>
        {connectionLabel}
      </Text>
      </>}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, gap: 12 },
  compactHero: { minHeight: 0, overflow: "hidden", gap: 6, paddingHorizontal: 12 },
  compactMark: { width: 36, height: 36, flexShrink: 1 },
  compactTitle: { fontSize: 18, letterSpacing: 0, flexShrink: 1 },
  capabilityAction: { minHeight: 44 },
  heroMark: { width: 112, height: 112, marginBottom: 10 },
  eyebrow: { fontSize: 11, fontFamily: Fonts.sansSemiBold, letterSpacing: 2 },
  heroTitle: { fontSize: 30, fontFamily: Fonts.sansSemiBold, textAlign: 'center', letterSpacing: -0.7 },
  heroBody: { maxWidth: 410, fontSize: 15, lineHeight: 23, fontFamily: Fonts.sans, textAlign: 'center' },
  heroCapabilities: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 12 },
  capability: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 8, borderWidth: 1, borderRadius: 999 },
  capabilityText: { fontSize: 12, fontFamily: Fonts.sansMedium },
  connectionStatus: { fontSize: 12, fontFamily: Fonts.sansMedium, marginTop: 4 },
});
