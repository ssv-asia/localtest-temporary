import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Fonts } from '@/constants/theme';

interface ThemeColors {
  text: string;
  textSecondary: string;
  textTertiary: string;
  accent: string;
  onTint: string;
  sheetBackground: string;
  sheetHandle: string;
  border: string;
  surface?: string;
}

interface ExtractedTasksSheetProps {
  visible: boolean;
  isDark: boolean;
  colors: ThemeColors;
  candidates: string[];
  onClose: () => void;
  onSchedule: (tasks: string[] | { index: number; prompt: string }[], whenMs: number) => Promise<number[] | void> | void;
}

const WHEN_PRESETS: { label: string; getMs: () => number }[] = [
  { label: 'In 1 hour', getMs: () => Date.now() + 60 * 60 * 1000 },
  { label: 'Today, 6 PM', getMs: () => { const d = new Date(); d.setHours(18, 0, 0, 0); if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); return d.getTime(); } },
  { label: 'Tomorrow, 9 AM', getMs: () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d.getTime(); } },
  { label: 'Tonight, 8 PM', getMs: () => { const d = new Date(); d.setHours(20, 0, 0, 0); if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); return d.getTime(); } },
];

function localDateString(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function tomorrowString() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return localDateString(date);
}

export function ExtractedTasksSheet({ visible, isDark, colors, candidates, onClose, onSchedule }: ExtractedTasksSheetProps) {
  const [selected, setSelected] = useState<Record<number, boolean>>({});
  const [presetIdx, setPresetIdx] = useState(1);
  const [customOpen, setCustomOpen] = useState(false);
  const [customDate, setCustomDate] = useState(tomorrowString);
  const [customHour, setCustomHour] = useState('09');
  const [customMinute, setCustomMinute] = useState('00');
  const [customIsPM, setCustomIsPM] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const next: Record<number, boolean> = {};
    candidates.forEach((_, index) => { next[index] = true; });
    setSelected(next);
    setPresetIdx(1);
    setCustomOpen(false);
    setCustomDate(tomorrowString());
    setCustomHour('09');
    setCustomMinute('00');
    setCustomIsPM(false);
  }, [visible, candidates]);

  const chosen = useMemo(() => Platform.OS === 'ios'
    ? candidates.flatMap((prompt, index) => selected[index] ? [{ index, prompt }] : [])
    : candidates.filter((_, index) => selected[index]), [candidates, selected]);
  const customTime = useMemo(() => {
    const match = customDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const hour = Number(customHour);
    const minute = Number(customMinute);
    if (!match || !Number.isInteger(hour) || hour < 1 || hour > 12 || !Number.isInteger(minute) || minute < 0 || minute > 59) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    date.setHours((hour % 12) + (customIsPM ? 12 : 0), minute, 0, 0);
    return date;
  }, [customDate, customHour, customMinute, customIsPM]);
  const selectedWhen = customOpen ? customTime?.getTime() : WHEN_PRESETS[presetIdx]?.getMs();
  const canSchedule = chosen.length > 0 && !!selectedWhen && selectedWhen > Date.now();
  const inputBg = colors.surface ?? (isDark ? '#242424' : '#F6F6F6');

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.overlay} onPress={onClose}>
          <Pressable onPress={(event) => event.stopPropagation()} style={{ width: '100%' }}>
            <View style={[styles.sheet, { backgroundColor: colors.sheetBackground }]}>
              <View style={[styles.handle, { backgroundColor: colors.sheetHandle }]} />
              <Text style={[styles.title, { color: colors.text }]}>Schedule from note</Text>
              <Text style={[styles.sub, { color: colors.textSecondary }]}>
                {candidates.length === 0 ? 'No actionable items found in this note.' : 'Choose the tasks and exact time they should run.'}
              </Text>

              <ScrollView style={{ maxHeight: customOpen ? 255 : 300 }} keyboardShouldPersistTaps="handled">
                {candidates.map((candidate, index) => (
                  <Pressable key={`${index}-${candidate}`} onPress={() => setSelected((current) => ({ ...current, [index]: !current[index] }))} style={({ pressed }) => [styles.row, { borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}>
                    <Ionicons name={selected[index] ? 'checkbox' : 'square-outline'} size={20} color={selected[index] ? colors.accent : colors.textTertiary} />
                    <Text style={[styles.rowText, { color: colors.text }]}>{candidate}</Text>
                  </Pressable>
                ))}

                {candidates.length > 0 && (
                  <>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>When?</Text>
                    <View style={styles.presetGrid}>
                      {WHEN_PRESETS.map((preset, index) => {
                        const active = !customOpen && presetIdx === index;
                        return (
                          <Pressable key={preset.label} onPress={() => { setPresetIdx(index); setCustomOpen(false); }} style={[styles.presetChip, { borderColor: colors.border, backgroundColor: active ? colors.accent : inputBg }]}>
                            <Text style={[styles.presetChipText, { color: active ? colors.onTint : colors.text }]}>{preset.label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Pressable onPress={() => setCustomOpen(true)} accessibilityRole="button" accessibilityLabel="Choose a custom date and time" style={[styles.customButton, { borderColor: colors.border, backgroundColor: customOpen ? colors.accent : inputBg }]}>
                      <Ionicons name="calendar-outline" size={17} color={customOpen ? colors.onTint : colors.accent} />
                      <Text style={{ fontFamily: Fonts.sansSemiBold, color: customOpen ? colors.onTint : colors.text }}>Custom date and time</Text>
                    </Pressable>
                    {customOpen && (
                      <View style={styles.customBlock}>
                        <View style={{ flex: 1.25 }}>
                          <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>Date (YYYY-MM-DD)</Text>
                          <TextInput value={customDate} onChangeText={setCustomDate} placeholder="2026-12-31" placeholderTextColor={colors.textTertiary} keyboardType="numbers-and-punctuation" maxLength={10} accessibilityLabel="Custom task date" style={[styles.dateInput, { color: colors.text, backgroundColor: inputBg, borderColor: colors.border }]} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>Time</Text>
                          <View style={styles.timeRow}>
                            <TextInput value={customHour} onChangeText={(value) => setCustomHour(value.replace(/\D/g, '').slice(0, 2))} placeholder="09" placeholderTextColor={colors.textTertiary} keyboardType="number-pad" maxLength={2} accessibilityLabel="Custom task hour" style={[styles.timeInput, { color: colors.text, backgroundColor: inputBg, borderColor: colors.border }]} />
                            <Text style={{ color: colors.textSecondary }}>:</Text>
                            <TextInput value={customMinute} onChangeText={(value) => setCustomMinute(value.replace(/\D/g, '').slice(0, 2))} placeholder="00" placeholderTextColor={colors.textTertiary} keyboardType="number-pad" maxLength={2} accessibilityLabel="Custom task minute" style={[styles.timeInput, { color: colors.text, backgroundColor: inputBg, borderColor: colors.border }]} />
                            <Pressable onPress={() => setCustomIsPM((value) => !value)} accessibilityRole="button" accessibilityLabel={`Custom task time ${customIsPM ? 'PM' : 'AM'}, switch`} style={[styles.ampm, { backgroundColor: colors.accent }]}><Text style={{ color: colors.onTint, fontFamily: Fonts.sansSemiBold }}>{customIsPM ? 'PM' : 'AM'}</Text></Pressable>
                          </View>
                        </View>
                      </View>
                    )}
                    {customOpen && customTime && (
                      <Text style={[styles.preview, { color: colors.textSecondary }]}>
                        {customTime.getTime() > Date.now() ? `Scheduled for ${customTime.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Choose a future date and time.'}
                      </Text>
                    )}
                  </>
                )}
              </ScrollView>

              <Pressable onPress={() => {
                if (!canSchedule || !selectedWhen) return;
                const result = onSchedule(chosen, selectedWhen);
                if (Platform.OS !== 'ios') return;
                void Promise.resolve(result).then((completed) => {
                  if (!completed?.length) return;
                  const completedSet = new Set(completed);
                  const remaining = candidates.flatMap((candidate, index) => selected[index] && !completedSet.has(index) ? [index] : []);
                  if (remaining.length === 0) { onClose(); return; }
                  setSelected(Object.fromEntries(remaining.map((index) => [index, true])));
                });
              }} disabled={!canSchedule} style={({ pressed }) => [styles.confirmBtn, { backgroundColor: colors.accent, opacity: !canSchedule ? 0.4 : pressed ? 0.8 : 1 }]}>
                <Text style={{ fontFamily: Fonts.sansSemiBold, fontSize: 15, color: colors.onTint }}>
                  {!chosen.length ? 'Select at least one' : !canSchedule ? 'Choose a valid future date and time' : `Schedule ${chosen.length} task${chosen.length === 1 ? '' : 's'}`}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32 },
  handle: { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 14 },
  title: { fontFamily: Fonts.sansSemiBold, fontSize: 17 },
  sub: { fontFamily: Fonts.sans, fontSize: 13, lineHeight: 18, marginTop: 4, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 11, borderBottomWidth: 0.633 },
  rowText: { flex: 1, fontFamily: Fonts.sans, fontSize: 14, lineHeight: 19 },
  label: { fontFamily: Fonts.sansMedium, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 16, marginBottom: 8 },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetChip: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 999, borderWidth: 0.633 },
  presetChipText: { fontFamily: Fonts.sansMedium, fontSize: 12 },
  customButton: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 10, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12 },
  customBlock: { flexDirection: 'row', gap: 10, marginTop: 12 },
  smallLabel: { fontFamily: Fonts.sansMedium, fontSize: 11, marginBottom: 5 },
  dateInput: { minHeight: 42, borderRadius: 9, borderWidth: 1, paddingHorizontal: 8, fontFamily: Fonts.sansMedium, fontSize: 13 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  timeInput: { width: 37, minHeight: 42, textAlign: 'center', borderRadius: 9, borderWidth: 1, paddingHorizontal: 2, fontFamily: Fonts.sansMedium, fontSize: 14 },
  ampm: { minHeight: 42, justifyContent: 'center', alignItems: 'center', borderRadius: 9, paddingHorizontal: 8 },
  preview: { marginTop: 8, fontFamily: Fonts.sans, fontSize: 12 },
  confirmBtn: { marginTop: 20, borderRadius: 12, paddingVertical: 15, alignItems: 'center' },
});
