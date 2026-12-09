import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { openExternalUrl } from '@/lib/open-external-url';

type Glyph = React.ComponentProps<typeof Ionicons>['name'];
type Detail = { icon: Glyph; title: string; body: string; example?: string };

const features: Detail[] = [
  { icon: 'chatbubble-ellipses-outline', title: 'Simple Chat', body: 'Ask a question, speak an idea, add a photo, get exact calculations, or ask for research with sources.' },
  { icon: 'alarm-outline', title: 'Daily Notes & tasks', body: 'Capture today’s plans or ideas and add reminders. Daily Notes save on this device first. Archive backup is optional. Notifications depend on your settings and task type.' },
  { icon: 'archive-outline', title: 'Archives & projects', body: 'Group chats in projects, or save files to a private Archive. Ask Simple Chat to find, compare and revise saved work in an eligible, writable Archive.' },
  { icon: 'cloud-outline', title: 'Agent Cloud', body: 'Give longer research or document work its own job. Choose an available model and return to the result later.' },
  { icon: 'qr-code-outline', title: 'Pair a computer', body: 'Link Expert AI Agent on Windows or Mac to use approved folders and computer tools. The desktop companion must be running and your plan must support it.' },
  { icon: 'document-text-outline', title: 'Writing & export', body: 'Turn a spoken idea into a poem, chapter or screenplay. Save it to a Daily Note or eligible Archive and export in supported formats.' },
  { icon: 'sparkles-outline', title: 'AI models', body: 'Simple Chat picks from eligible models automatically. Agent Cloud offers a picker for models available to your account.' },
];

const examples: Detail[] = [
  { icon: 'archive-outline', title: 'Start a library for your work', example: 'Create a private Studio archive for my project.', body: 'A private Archive gives your briefs, decisions and source files a place you can come back to.' },
  { icon: 'folder-open-outline', title: 'Pick up where you left off', example: 'Compare my latest two Studio briefs and save the changes.', body: 'Find related files and review a proposed Markdown summary before it’s saved to your Archive.' },
  { icon: 'search-outline', title: 'Find a note without its filename', example: 'Find yesterday’s note in the Studio archive. What did I decide?', body: 'Search your connected Archive by date or description and open the relevant note.' },
  { icon: 'alarm-outline', title: 'Turn a thought into a next step', example: 'Summarise today’s story and add a follow-up to my Daily Note.', body: 'Get the short version instead of the whole note, then review what gets appended.' },
  { icon: 'create-outline', title: 'Write and revise a scene', example: 'Turn this voice idea into a Fountain scene I can revise.', body: 'Draft from speech, keep it in your Archive or Daily Notes, and ask for the next revision.' },
  { icon: 'cloud-outline', title: 'Research while you do something else', example: 'Compare three ways to learn lighting design and cite the sources.', body: 'Give the work to Agent Cloud, then return to the task chat for the result.' },
  { icon: 'desktop-outline', title: 'Work on your own files', example: 'Find the latest project brief on my paired computer.', body: 'Use Agent Pair to work with an approved folder while the Agent is running.' },
];

type Control = { icon: Glyph; label: string; detail: string };
const toolbar: Control[] = [
  { icon: 'create-outline', label: 'New chat', detail: 'Start a fresh conversation without the previous chat’s context.' },
  { icon: 'time-outline', label: 'History', detail: 'Find and reopen saved conversations, or group them in a project.' },
  { icon: 'calendar-outline', label: 'Planner', detail: 'Open Daily Notes and Scheduled Tasks.' },
  { icon: 'search-outline', label: 'Search chat', detail: 'Find a phrase or detail inside your current conversation.' },
  { icon: 'archive-outline', label: 'Your Knowledge', detail: 'Open Archive, Projects and Documents.' },
  { icon: 'qr-code-outline', label: 'Pair computer', detail: 'Connect Expert AI Agent and choose which computer workspace it can use.' },
];
const composerControls: Control[] = [
  { icon: 'image-outline', label: 'Attach', detail: 'Add a photo, screenshot or file.' },
  { icon: 'mic-outline', label: 'Speak', detail: 'Dictate a message and review it before sending.' },
  { icon: 'arrow-up-outline', label: 'Send', detail: 'Send the text in the composer. Nothing is sent from this practice panel.' },
];
const nextHints = ['See what you can ask', 'See other devices', 'Continue to account', 'Open starter setup', 'Continue without creating an Archive'];

const downloads = [
  { glyph: 'phone-portrait-outline' as const, label: 'Expert AI for Android', note: 'Get the Android app on Google Play.', url: 'https://play.google.com/store/apps/details?id=com.ssvasia.expertai' },
  { glyph: 'desktop-outline' as const, label: 'Mac Agent beta', note: 'Optional desktop companion. Open the invite after installing TestFlight.', url: 'https://testflight.apple.com/join/Ncjh7FSs' },
  { glyph: 'desktop-outline' as const, label: 'Windows Agent', note: 'Optional desktop companion in Microsoft Store.', url: 'https://apps.microsoft.com/detail/9mtsrsf6slqb' },
  { glyph: 'globe-outline' as const, label: 'Use Expert AI on the web', note: 'No install needed.', url: 'https://app.ssv.asia/' },
];

const planCards: Detail[] = [
  { icon: 'person-outline', title: 'Community', body: 'Create a free account and start with everyday chat.' },
  { icon: 'time-outline', title: 'Guest Trial', body: 'Try basic chat without creating an account. Store subscriptions are separate.' },
  { icon: 'sparkles-outline', title: 'Paid plans', body: 'See the plans available in your account for current features and limits.' },
];

type Props = { dark: boolean; token?: string; guest: boolean; onSignIn: (mode: 'create' | 'signin') => void; onTrial: () => void; onFinish: () => void; onDraft: (prompt: string) => void; onOpenArchive: () => void };
export function IosOnboarding({ dark, token, guest, onSignIn, onTrial, onFinish, onDraft, onOpenArchive }: Props) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const compact = height < 600;
  const side = width < 360 ? 14 : 22;
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [archiveName, setArchiveName] = useState('');
  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [archiveKind, setArchiveKind] = useState('Project');
  const starterReady = Boolean(archiveName.trim() && subject.trim());
  const [selectedControl, setSelectedControl] = useState<Control>(toolbar[2]);
  const title = ['A place for the things you learn', 'What can I get done?', 'Use Expert AI elsewhere', 'Choose how to start', 'Make it yours'][page];
  const nextLabel = page === 4 ? "I'll set it up later" : page === 3 ? "Get started" : "Next";
  const [selectedExample, setSelectedExample] = useState(0);
  const intro = [
    'Ask a question, make a plan, and save what matters.',
    'Try these prompts in your own words. Pick one to see how it works.',
    'Expert AI is already on this device. These links are for your other devices.',
    token && !guest ? 'You are signed in. Go straight to setup when ready.' : 'Sign in, start free, or explore without an Archive.',
    'Prepare an Archive for a project, or start with a Daily Note.'
  ][page];
  const bg = dark ? '#191522' : '#FBF9FF';
  const fg = dark ? '#FAF6FF' : '#281A3A';
  const sub = dark ? '#D5C8DF' : '#655473';
  const border = dark ? '#564365' : '#DBCEE9';
  const accent = dark ? '#D8BFFF' : '#62449B';
  const go = (newPage: number) => { setExpanded(null); setPage(newPage); };
  const open = (url: string) => { void openExternalUrl(url, 'Expert AI download'); };
  const button = (label: string, action: () => void, primary = false) => <Pressable accessibilityRole="button" onPress={action} style={[styles.button, { borderColor: border }, primary && styles.primary]}><Text style={[styles.label, { color: primary ? '#FFF' : fg }]}>{label}</Text></Pressable>;
  const control = (item: Control) => <Pressable key={item.label} accessibilityRole="button" accessibilityLabel={'Practice: ' + item.label} accessibilityState={{ selected: selectedControl === item }} onPress={() => setSelectedControl(item)} style={[styles.practiceControl, selectedControl === item && { backgroundColor: dark ? '#45345C' : '#EDE3FD' }, item.label === 'Send' && styles.practiceSend]}>
    {item.label === 'Send' ? <Text style={[styles.small, { color: '#FFF', fontWeight: '700' }]}>Send</Text> : <Ionicons name={item.icon} color={accent} size={22} />}
  </Pressable>;
  const cards = (items: Detail[]) => items.map(item => {
    const isOpen = expanded === item.title;
    return <View key={item.title} style={[styles.card, { borderColor: border }]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }} accessibilityLabel={`${item.title}, ${isOpen ? 'hide details' : 'tap to learn more'}`} onPress={() => setExpanded(isOpen ? null : item.title)} style={styles.cardButton}>
        <Ionicons name={item.icon} color={accent} size={22} />
        <View style={styles.cardLabel}><Text style={[styles.label, { color: fg }]}>{item.title}</Text></View>
        <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={20} color={accent} />
      </Pressable>
      {isOpen && <View style={styles.details}>
        {item.example && <Text style={[styles.label, { color: fg }]}>“{item.example}”</Text>}
        <Text style={[styles.copy, { color: sub }]}>{item.body}</Text>
      </View>}
    </View>;
  });

  return <View style={[styles.overlay, { backgroundColor: bg }]} accessibilityViewIsModal accessibilityLabel="Expert AI introduction">
    <View style={[styles.header, { paddingTop: insets.top + 8, paddingHorizontal: side }]}>

        <Image source={require('@/assets/images/expert-ai-owl-transparent.png')} resizeMode="contain" style={styles.mark} />
        <Text style={[styles.label, { color: fg, flex: 1 }]}>Expert AI</Text>
        {button('Skip intro', onFinish)}
    </View>
    <View style={[styles.navigation, { paddingHorizontal: side, gap: compact ? 5 : 8, borderBottomColor: border }]} testID="onboarding-navigation">
      <View accessible accessibilityLabel={"Step " + (page + 1) + " of 5"} style={styles.progress}>
        {Array.from({ length: 5 }, (_, i) => <View key={i} style={[styles.progressDot, { backgroundColor: i <= page ? accent : border }]} />)}
      </View>
      <Text accessibilityRole="header" style={[styles.title, compact && styles.compactTitle, { color: fg }]}>{title}</Text>
      <Text style={[styles.copy, compact && styles.compactCopy, { color: sub }]}>{intro}</Text>
      <View style={styles.navigationActions}>
        {page > 0 && button('Back', () => go(page - 1))}
        <Pressable testID="onboarding-next" accessibilityRole="button" accessibilityLabel={nextLabel} accessibilityHint={nextHints[page]} onPress={() => page === 4 ? onFinish() : go(page + 1)} style={[styles.button, styles.primary, styles.next]}>
          <Text style={[styles.label, styles.nextLabel, { color: "#FFF" }]}>{nextLabel}</Text><Ionicons name="arrow-forward" color="#FFF" size={18} />
        </Pressable>
      </View>
    </View>
    <ScrollView testID="onboarding-scroll" key={page} style={styles.scroll} contentContainerStyle={[styles.content, { paddingTop: compact ? 8 : 14, paddingBottom: insets.bottom + 26, paddingHorizontal: side }]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      {page === 0 && <>
        <Text style={[styles.small, { color: sub }]}>Try a button below or open a feature to learn more.</Text>
        <View style={[styles.practice, { borderColor: border }]}>
          <View style={styles.practiceHeader}><Text accessibilityRole="header" style={[styles.label, styles.practiceHeading, { color: fg }]}>What the buttons do</Text></View>
          <View style={[styles.practiceRow, { borderTopColor: border }]}>{toolbar.map(item => control(item))}</View>
          <View style={[styles.practiceRow, { borderTopColor: border }]}><Text style={[styles.small, styles.practicePlaceholder, { color: sub }]}>Message</Text>{composerControls.map(item => control(item))}</View>
          <Text accessibilityLiveRegion="polite" style={[styles.small, styles.practiceExplanation, { color: sub }]}>{selectedControl.label}: {selectedControl.detail}</Text>
        </View>
        {cards(features)}
      </>}
      {page === 1 && <>
        <View accessibilityLabel="Use cases" style={styles.exampleChoices}>
          {examples.map((item, index) => {
            const selected = index === selectedExample;
            const choice = ['Create an Archive', 'Compare briefs', 'Find a note', 'Daily Notes', 'Revise a scene', 'Research', 'Paired computer'][index];
            return <Pressable key={choice} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={choice}
              style={[styles.exampleChoice, { borderColor: selected ? accent : border, backgroundColor: selected ? (dark ? '#45345C' : '#EDE3FD') : 'transparent' }]}
              onPress={() => setSelectedExample(index)}><Ionicons name={item.icon} size={17} color={accent} /><Text style={[styles.small, { color: fg }]}>{choice}</Text></Pressable>;
          })}
        </View>
        <View style={[styles.exampleResult, { borderColor: border }]} accessibilityLiveRegion="polite">
          <Text style={[styles.label, { color: fg }]}>{examples[selectedExample].title}</Text>
          <Text style={[styles.small, { color: sub }]}>What you can ask</Text>
          <Text style={[styles.copy, { color: fg }]}>{examples[selectedExample].example}</Text>
          <Text style={[styles.small, { color: sub }]}>What Expert AI does</Text>
          <Text style={[styles.copy, { color: fg }]}>{examples[selectedExample].body}</Text>
        </View>
      </>}
      {page === 2 && <>
        {downloads.map(device => <View key={device.label} style={[styles.card, { borderColor: border }]}><Pressable accessibilityRole="link" accessibilityLabel={device.label} onPress={() => open(device.url)} style={styles.cardButton}>
          <Ionicons name={device.glyph} size={24} color={accent} /><View style={styles.cardLabel}><Text style={[styles.label, { color: fg }]}>{device.label}</Text><Text style={[styles.small, { color: sub }]}>{device.note}</Text></View><Ionicons name="open-outline" size={19} color={accent} />
        </Pressable></View>)}
        {button('Get Apple TestFlight', () => open('https://apps.apple.com/app/testflight/id899247664'))}
      </>}
      {page === 3 && <>
        {(!token || guest) && <>{button('Sign in', () => onSignIn('signin'), true)}{button('Create a free account', () => onSignIn('create'))}{!token && button('Try without an account', onTrial)}</>}
        <Text style={[styles.copy, { color: sub }]}>Tap a plan to see what’s included.</Text>
        {cards(planCards)}
      </>}
      {page === 4 && <>
        <Text accessibilityRole="header" style={[styles.label, { color: fg }]}>Set up a private Archive</Text>
        <Text style={[styles.copy, { color: sub }]}>Nothing is sent or created here. Review your starter prompt in Simple Chat before sending it.</Text>
        <View style={styles.exampleChoices}>
          {['Project', 'Study', 'Personal'].map(kind => <Pressable key={kind} accessibilityRole="button" accessibilityState={{ selected: kind === archiveKind }} onPress={() => setArchiveKind(kind)}
            style={[styles.exampleChoice, { borderColor: kind === archiveKind ? accent : border }]}>
            <Text style={[styles.small, { color: fg }]}>{kind}</Text>
          </Pressable>)}
        </View>
        <TextInput accessibilityLabel="Archive name" placeholder="Archive name" placeholderTextColor={sub} value={archiveName} onChangeText={setArchiveName} maxLength={60}
          style={{ minHeight: 48, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: border, color: fg }} />
        <TextInput accessibilityLabel="Subject" placeholder="Subject" placeholderTextColor={sub} value={subject} onChangeText={setSubject} maxLength={60}
          style={{ minHeight: 48, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: border, color: fg }} />
        <TextInput accessibilityLabel="First topic, optional" placeholder="First topic (optional)" placeholderTextColor={sub} value={topic} onChangeText={setTopic} maxLength={60}
          style={{ minHeight: 48, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: border, color: fg }} />
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !starterReady }} disabled={!starterReady}
          onPress={() => onDraft('Create a private archive named ' + JSON.stringify(archiveName.trim()) + ' for my ' + archiveKind.toLowerCase() + ' on ' + JSON.stringify(subject.trim()) + '. Use ' + JSON.stringify(subject.trim()) + ' as the first folder' + (topic.trim() ? ' with ' + JSON.stringify(topic.trim()) + ' as its first topic' : '') + '. Explain what was created.')}
          style={[styles.button, styles.primary, { opacity: starterReady ? 1 : 0.45 }]}>
          <Text style={[styles.label, { color: '#FFF' }]}>Review prompt in chat</Text>
        </Pressable>
        {button('Open Archives', onOpenArchive)}
        {button('Start with a Daily Note', () => onDraft('Open my Daily Note.'))}
      </>}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 100 },
  content: { gap: 14, width: '100%', maxWidth: 680, alignSelf: 'center' },
  header: { flexDirection: 'row', gap: 8, alignItems: 'center', width: '100%', maxWidth: 680, alignSelf: 'center', paddingBottom: 4 },
  mark: { width: 34, height: 34 },
  scroll: { minHeight: 0, flex: 1 },
  navigation: { alignSelf: 'center', width: '100%', maxWidth: 680, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  navigationActions: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  next: { minWidth: 138, minHeight: 48, flexDirection: 'row', flexShrink: 1, gap: 8 },
  nextLabel: { flexShrink: 1, textAlign: 'center' },
  compactCopy: { fontSize: 14, lineHeight: 19 },
  exampleChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  exampleChoice: { minHeight: 44, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 999 },
  exampleResult: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 6 },
  compactTitle: { fontSize: 25, lineHeight: 31 },
  title: { fontSize: 31, lineHeight: 38, fontWeight: '700' },
  label: { fontSize: 15, fontWeight: '600' },
  copy: { fontSize: 16, lineHeight: 23 },
  small: { fontSize: 13, lineHeight: 18 },
  progress: { flexDirection: 'row', gap: 7 },
  progressDot: { flex: 1, height: 4, borderRadius: 5 },
  practice: { borderWidth: 1, borderRadius: 12 },
  practiceHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 9 },
  practiceHeading: { flex: 1 },
  practiceControl: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  practiceSend: { backgroundColor: '#62449B', paddingHorizontal: 8, marginVertical: 3 },
  practiceRow: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth },
  practicePlaceholder: { flex: 1, paddingLeft: 8 },
  practiceExplanation: { paddingHorizontal: 8, paddingBottom: 8 },
  button: { minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  primary: { backgroundColor: '#62449B', borderColor: '#62449B' },
  card: { borderWidth: 1, borderRadius: 12 },
  cardButton: { flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 58, paddingHorizontal: 12, paddingVertical: 9 },
  cardLabel: { flex: 1, gap: 3 },
  details: { paddingHorizontal: 12, paddingBottom: 14, gap: 7 },
});
