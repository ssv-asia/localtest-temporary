import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getSession } from '@/lib/auth';
import { listDailyNotes } from '@/lib/daily-notes';
import { getDailyBackupOptIn, getDailyBackupReceipt, setDailyBackupOptIn, previewHistoricalDailyBackups,
  HISTORY_BACKUP_LIMIT, runHistoricalDailyBackup, stopHistoricalDailyBackup, isHistoricalDailyBackupRunning } from './archive-backup-auto';
import {
  loadDailyBackupDestinations, rememberDailyBackupDestination, saveDailyArchiveBackup, verifyDailyArchiveBackup,
  type DailyBackupDraft,
} from './archive-backup';

type Colors = { text: string; textSecondary: string; border: string; accent: string };
type Destinations = Awaited<ReturnType<typeof loadDailyBackupDestinations>>;

export function DailyNoteArchiveBackup({ draft, colors, onClose }: {
  draft: DailyBackupDraft;
  colors: Colors;
  onClose: () => void;
}) {
  const { bottom } = useSafeAreaInsets();
  const [destinations, setDestinations] = useState<Destinations | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [remember, setRemember] = useState(false);
  const [status, setStatus] = useState('Checking your linked private archives…');
  const [busy, setBusy] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [finished, setFinished] = useState(false);
  const [localOptIn, setLocalOptIn] = useState<{ account: string; id: string } | null>(null);
  const [batchActive, setBatchActive] = useState(false);
  const [batchStatus, setBatchStatus] = useState<string | null>(null);
  const [archivedToday, setArchivedToday] = useState<string | null>(null);
  const alive = useRef(false);
  const working = useRef(false);
  const attempts = useRef(new Set<string>());

  useEffect(() => {
    alive.current = true;
    let active = true;
    void getSession().then(async session => {
      const account = session?.email.trim().toLowerCase() ?? '';
      const optIn = await getDailyBackupOptIn(account);
      if (active && optIn) setLocalOptIn({ account, id: optIn.id });
    }).catch(() => {});
    loadDailyBackupDestinations().then((result) => {
      if (!active) return;
      setDestinations(result);
      setSelected(result.remembered);
      setRemember(result.remembered !== null);
      setStatus(!result.enabled ? 'Safe archive backup isn’t available on this Gateway yet. You can still copy Markdown.'
        : !result.archives.length ? 'Create or link a private archive, then reopen this screen.' : '');
    }).catch((error) => { if (active) setStatus(error instanceof Error ? error.message : 'Could not load your private archives.'); });
    return () => { active = false; alive.current = false; };
  }, []);

  const selection = destinations?.archives.find(item => item.id === selected);
  const runningBatch = !!destinations && !!selection && isHistoricalDailyBackupRunning(destinations.account, selection.id);
  useEffect(() => {
    setArchivedToday(null);
    if (!destinations || !selected) return;
    let active = true;
    void getDailyBackupReceipt(destinations.account, selected, draft.path).then(receipt => {
      if (!active || !receipt) return;
      setArchivedToday(receipt === 'verified' ? 'A copy exists. Later edits stay on this device.'
        : 'Check Archive before retrying a previous attempt.');
    }).catch(() => {});
    return () => { active = false; };
  }, [destinations, selected, draft.path, batchActive]);
  const label = (name: string) => <Text style={[styles.buttonText, { color: colors.accent }]}>{name}</Text>;

  const backup = async () => {
    if (!destinations?.enabled || !selection || working.current || attempts.current.has(selection.id)) return;
    working.current = true;
    attempts.current.add(selection.id);
    setBusy(true);
    setStatus('Saving one dated copy…');
    try {
      const outcome = await saveDailyArchiveBackup({ account: destinations.account, id: selection.id, draft, supported: destinations.enabled });
      if (!alive.current) return;
      if (outcome === 'verified') {
        let remembered = true;
        try {
          await rememberDailyBackupDestination(destinations.account, remember ? selection.id : null);
        } catch { remembered = false; }
        if (!alive.current) return;
        setFinished(true);
        setStatus('Backup saved and verified.' + (remembered ? '' : ' Your destination preference could not be saved.'));
      } else if (outcome === 'conflict' || outcome === 'unknown') {
        setUnknown(true);
        setStatus(outcome === 'conflict'
          ? 'The archive changed or a file is already there. Nothing was overwritten. You can check for the exact copy.'
          : 'Expert AI couldn’t verify the backup. Check for the exact copy before starting another backup.');
      } else {
        setStatus(outcome === 'unsupported'
          ? 'This archive or safe backup is no longer available. No write was confirmed.'
          : outcome === 'too_large' ? 'This note cannot fit in a single backup file. You can still copy its Markdown.'
            : 'The backup was declined. Check your connection and write access or choose another private archive.');
      }
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const check = async () => {
    if (!destinations || !selection || working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const matches = await verifyDailyArchiveBackup(destinations.account, selection.id, draft);
      if (!alive.current) return;
      if (matches) {
        setFinished(true);
        setUnknown(false);
        setStatus('The archive has an exact copy of this note.');
      } else {
        setStatus('The existing file does not match this note. It was left unchanged.');
      }
    } catch {
      if (alive.current) setStatus('An exact archive copy couldn’t be confirmed. No new write was attempted.');
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const copy = async () => {
    try {
      const copied = await Clipboard.setStringAsync(draft.markdown);
      if (alive.current) setStatus(copied ? 'Markdown copied. Copying did not upload anything.' : 'Couldn’t copy Markdown.');
    } catch {
      if (alive.current) setStatus('Couldn’t copy Markdown.');
    }
  };

  const setFuture = async (account: string, archiveId: string | null) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await setDailyBackupOptIn(account, archiveId);
      if (alive.current) {
        setLocalOptIn(archiveId ? { account, id: archiveId } : null);
        setStatus(archiveId ? 'Future local saves will be eligible for one dated copy.'
          : 'Future backups are off. A copy already in progress may still finish.');
      }
    } catch { if (alive.current) setStatus('Could not update the backup preference.'); }
    finally { working.current = false; if (alive.current) setBusy(false); }
  };

  const previewHistory = async () => {
    if (!destinations?.enabled || !selection || working.current || batchActive) return;
    working.current = true;
    setBusy(true);
    try {
      const { account } = destinations;
      const { id, name } = selection;
      const pending = await previewHistoricalDailyBackups(account, id, await listDailyNotes());
      if (!alive.current) return;
      if (!pending.length) { setBatchStatus('No saved local notes are ready for this archive.'); return; }
      const dates = pending.map(item => item.path.slice(12, -3)).join(', ');
      Alert.alert('Copy existing Daily Notes?', 'Archive: ' + name + '\nFolder: Daily Notes\n' + pending.length
        + ' local note(s): ' + dates + '\n\nExisting files are never replaced. Expert AI must be running to copy these notes.', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Copy these notes', onPress: () => {
          if (!alive.current) return;
          setBatchActive(true);
          setBatchStatus('Copying approved notes. You can return to writing.');
          void runHistoricalDailyBackup(account, id, pending).then(result => {
            if (!alive.current) return;
            setBatchStatus('Verified: ' + result.verified + '. Skipped: ' + result.skipped + '. Not verified: ' + result.uncertain
              + '.' + (result.stopped ? ' The batch stopped before all notes were checked.' : ''));
          }).catch(() => { if (alive.current) setBatchStatus('The backup did not finish. Check the selected archive.'); })
            .finally(() => { if (alive.current) setBatchActive(false); });
        } },
      ]);
    } catch { if (alive.current) setBatchStatus('Could not prepare a safe backup of local notes.'); }
    finally { working.current = false; if (alive.current) setBusy(false); }
  };

  return (
    <View style={styles.root}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable accessibilityRole="button" disabled={busy} onPress={onClose} style={styles.action}>
          {label('Back')}
        </Pressable>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Back up Daily Note</Text>
      </View>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: Math.max(bottom, 20) }]} keyboardShouldPersistTaps="handled">
        <Text style={[styles.note, { color: colors.textSecondary }]}>
          Save Markdown copies in a linked private archive. Nothing is overwritten or synced back to your phone.
        </Text>
        <Text selectable style={[styles.path, { color: colors.text }]}>{draft.path}</Text>
        {!!destinations?.archives.length && (
          <View accessibilityLabel="Choose a private archive">
            {destinations.archives.map(archive => (
              <Pressable key={archive.id} accessibilityRole="radio" accessibilityState={{ checked: selected === archive.id, disabled: busy || finished || unknown || batchActive || runningBatch }}
                disabled={busy || finished || unknown || batchActive || runningBatch}
                onPress={() => { setSelected(archive.id); if (destinations.enabled) setStatus(''); }}
                style={[styles.archive, { borderColor: selected === archive.id ? colors.accent : colors.border }]}>
                <Text style={{ color: colors.text, fontWeight: selected === archive.id ? '700' : '400' }}>{archive.name}</Text>
                {!!archive.repoFullName && <Text style={[styles.note, { color: colors.textSecondary }]}>{archive.repoFullName}</Text>}
              </Pressable>
            ))}
          </View>
        )}
        {!!archivedToday && <Text style={[styles.note, { color: colors.textSecondary }]}>{archivedToday}</Text>}
        {!!localOptIn && (
          <View>
            <Text style={[styles.note, { color: colors.textSecondary }]}>{'Future backups are on for '
              + (destinations?.archives.find(item => item.id === localOptIn.id)?.name ?? 'your previously selected archive') + '.'}</Text>
            <Pressable accessibilityRole="button" disabled={busy} style={styles.action} onPress={() => { void setFuture(localOptIn.account, null); }}>
              {label('Turn off future backups')}
            </Pressable>
          </View>
        )}
        {destinations?.enabled && selection && localOptIn?.id !== selection.id && (
          <Pressable accessibilityRole="button" disabled={busy} style={styles.action} onPress={() => Alert.alert(
            'Enable future backups?', 'After a future save, Expert AI may copy today’s note to ' + selection.name
              + ' / Daily Notes while the app runs. One copy per date. Later edits stay on this device. This does not copy existing history or run with the app closed.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Enable', onPress: () => { void setFuture(destinations.account, selection.id); } },
              ])}>
            {label(localOptIn ? 'Change future backup archive' : 'Back up future notes')}
          </Pressable>
        )}
        {destinations?.enabled && selection && !batchActive && !runningBatch && (
          <Pressable accessibilityRole="button" disabled={busy} style={styles.action} onPress={() => { void previewHistory(); }}>
            {label('Review up to ' + HISTORY_BACKUP_LIMIT + ' existing notes')}
          </Pressable>
        )}
        {destinations && selection && (batchActive || runningBatch) && (
          <Pressable accessibilityRole="button" style={styles.action} onPress={() => {
            stopHistoricalDailyBackup(destinations.account, selection.id); setBatchStatus('Stopping after the current attempt.');
          }}>
            {label('Stop copying existing notes')}
          </Pressable>
        )}
        {!!batchStatus && <Text accessibilityLiveRegion="polite" style={[styles.note, { color: colors.textSecondary }]}>{batchStatus}</Text>}
        {!!selection && destinations?.enabled && !finished && (
          <View style={styles.option}>
            <Text style={[styles.note, { color: colors.textSecondary, flex: 1 }]}>Remember this archive on this device</Text>
            <Switch accessibilityLabel="Remember this archive on this device" disabled={busy || unknown} value={remember} onValueChange={setRemember} />
          </View>
        )}
        {destinations?.enabled && selection && !finished && !unknown && !attempts.current.has(selection.id) && (
          <Pressable accessibilityRole="button" disabled={busy} style={styles.action}
            onPress={() => Alert.alert('Create a private backup?', selection.name + '\n' + draft.path, [
              { text: 'Cancel', style: 'cancel' }, { text: 'Back up note', onPress: () => { void backup(); } },
            ])}>
            {label('Back up today’s note')}
          </Pressable>
        )}
        {unknown && (
          <Pressable accessibilityRole="button" disabled={busy} style={styles.action} onPress={() => { void check(); }}>
            {label('Check exact saved copy')}
          </Pressable>
        )}
        <Pressable accessibilityRole="button" disabled={busy} style={styles.action} onPress={() => { void copy(); }}>
          {label('Copy Markdown instead')}
        </Pressable>
        {!!status && <Text accessibilityLiveRegion="polite" style={[styles.note, { color: colors.textSecondary }]}>{status}</Text>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16 },
  title: { flexShrink: 1, fontSize: 19, fontWeight: '700' },
  body: { padding: 18, gap: 12 },
  path: { fontSize: 16, fontWeight: '600' },
  archive: { paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderRadius: 8, marginVertical: 3, minHeight: 48, justifyContent: 'center' },
  action: { minHeight: 44, justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '600' },
  note: { fontSize: 14, lineHeight: 20 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
