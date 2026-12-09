// Daily Notes — a per-day local scratchpad with an archive, deeply tied into the
// chat model (see app/simple-chat.tsx). Device-local only, never synced to the
// gateway. Storage mirrors lib/chat-history.ts exactly: one JSON file on native
// via expo-file-system/legacy, localStorage on web, and an in-memory cache.
//
// Why one JSON file and not one .md file per day: the legacy file API is the only
// storage this app has used without crashing on device (see the chat-history.ts
// header for the File/Paths + SecureStore history). A single bounded document is
// the proven-safe shape. The note *body* is still markdown text — "a .md file" is
// the mental model the user works in, we just persist the collection as one blob.
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

export interface DailyNote {
  /** Local calendar day, `YYYY-MM-DD` — also the stable id. */
  id: string;
  /** Human title, e.g. "Friday, 29 Aug 2026". */
  title: string;
  /** Markdown body. */
  body: string;
  /** False until the user actually edits away from the seeded template — used so
   *  an auto-created but untouched note doesn't count toward the streak. */
  touched: boolean;
  createdAt: number;
  updatedAt: number;
}

const STORAGE_KEY = 'daily_notes_v1';
const notesPath = `${FileSystem.documentDirectory}${STORAGE_KEY}.json`;
const notesBackupPath = `${notesPath}.bak`;
const notesTempPath = `${notesPath}.tmp`;

// Keep the on-device archive bounded — a year of notes is plenty and keeps the
// single-file read/write cheap. Oldest are dropped first.
const MAX_NOTES = 400;

let cache: DailyNote[] | null = null;
// Every note mutation writes the same bounded document. Serialize those writes
// so a debounced editor save cannot race an append/delete and restore stale data.
let writeChain: Promise<void> = Promise.resolve();

async function readRaw(): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  }
  let found = false;
  for (const path of [notesPath, notesBackupPath, notesTempPath]) {
    try {
      const info = await FileSystem.getInfoAsync(path);
      if (!info.exists) continue;
      found = true;
      const raw = await FileSystem.readAsStringAsync(path);
      if (Array.isArray(JSON.parse(raw))) return raw;
    } catch {
      // Try the backup or completed temporary snapshot.
    }
  }
  if (found) throw new Error('No valid daily-notes snapshot found');
  return null;
}

async function writeRaw(value: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.setItem(STORAGE_KEY, value);
    return;
  }
  await FileSystem.writeAsStringAsync(notesTempPath, value);
  const current = await FileSystem.getInfoAsync(notesPath);
  if (current.exists) {
    await FileSystem.deleteAsync(notesBackupPath, { idempotent: true });
    await FileSystem.copyAsync({ from: notesPath, to: notesBackupPath });
    await FileSystem.deleteAsync(notesPath, { idempotent: true });
  }
  await FileSystem.moveAsync({ from: notesTempPath, to: notesPath });
}

async function readAll(): Promise<DailyNote[]> {
  if (cache) return cache;
  try {
    const raw = await readRaw();
    const parsed = raw ? JSON.parse(raw) : [];
    cache = Array.isArray(parsed) ? (parsed as DailyNote[]) : [];
  } catch (error) {
    if (cache) return cache;
    throw error;
  }
  return cache;
}

/** `YYYY-MM-DD` for the given date in the DEVICE's local timezone (not UTC —
 *  `toISOString` would roll over at the wrong moment for most of the world). */
export function localDayKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dateFromKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

/** "Friday, 29 Aug 2026" */
export function dailyNoteTitle(key: string): string {
  return dateFromKey(key).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Pull `- [ ]` style open checkbox items out of a markdown body. */
export function extractOpenTasks(body: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const line of body.split('\n')) {
    const m = line.match(/^\s*[-*]\s*\[ \]\s*(.+\S)\s*$/);
    if (m) {
      const text = m[1].trim();
      const k = text.toLowerCase();
      if (text && !seen.has(k)) {
        seen.add(k);
        out.push(text);
      }
    }
  }
  return out;
}

function buildTemplate(key: string, carried: string[]): string {
  let t = `# ${dailyNoteTitle(key)}\n\n## Focus\n- [ ] \n- [ ] \n- [ ] \n\n## Notes\n- `;
  if (carried.length > 0) {
    t += `\n\n## Carried over\n${carried.map((c) => `- [ ] ${c}`).join('\n')}`;
  }
  return t;
}

/** Newest-first list of every stored note. */
export async function listDailyNotes(): Promise<DailyNote[]> {
  const all = await readAll();
  return [...all].sort((a, b) => (a.id < b.id ? 1 : -1));
}

export async function getDailyNote(id: string): Promise<DailyNote | null> {
  const all = await readAll();
  return all.find((n) => n.id === id) ?? null;
}

/** Bypass the in-memory cache when an app tool needs to prove a stored result. */
async function getPersistedDailyNote(id: string): Promise<DailyNote | null> {
  await writeChain;
  const raw = Platform.OS === 'web' ? localStorage.getItem(STORAGE_KEY) : await readRaw();
  if (raw == null) return null;
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('Invalid daily-notes snapshot');
  return (parsed as DailyNote[]).find((note) => note.id === id) ?? null;
}

/** Today's note, creating it (with carry-forward of yesterday's unchecked Focus
 *  items) the first time it's opened on a new local day. */
export async function getOrCreateTodayNote(): Promise<DailyNote> {
  const key = localDayKey();
  let result: DailyNote | null = null;
  const operation = writeChain.then(async () => {
    cache = null;
    const all = await readAll();
    result = all.find((note) => note.id === key) ?? null;
    if (result) return;

    // Carry forward any still-open checkbox items from the most recent prior note.
    const prior = [...all].sort((a, b) => (a.id < b.id ? 1 : -1)).find((note) => note.id < key);
    const carried = prior ? extractOpenTasks(prior.body).slice(0, 12) : [];
    const now = Date.now();
    const note: DailyNote = {
      id: key,
      title: dailyNoteTitle(key),
      body: buildTemplate(key, carried),
      touched: false,
      createdAt: now,
      updatedAt: now,
    };
    result = note;
    const bounded = [note, ...all].sort((a, b) => (a.id < b.id ? 1 : -1)).slice(0, MAX_NOTES);
    await writeRaw(JSON.stringify(bounded));
    cache = bounded;
  });
  writeChain = operation.then(() => undefined).catch(() => {});
  await operation;
  return result!;
}

function captureArchiveBackupAuthor(id: string) {
  if (Platform.OS !== 'ios' || id !== localDayKey()) return null;
  return import("./auth").then(({ getSession }) => getSession())
    .then(session => session?.email.trim().toLowerCase() ?? "").catch(() => "");
}

function offerSavedNoteToArchive(author: Promise<string> | null, note: DailyNote | undefined) {
  if (!author || !note) return;
  void author.then(async account => {
    if (!account) return;
    const { queueDailyBackupAfterLocalSave } = await import("@/features/daily-notes/archive-backup-auto");
    await queueDailyBackupAfterLocalSave(account, note.updatedAt, note);
  }).catch(() => {});
}

export async function saveDailyNoteBody(id: string, body: string): Promise<void> {
  const backupAuthor = captureArchiveBackupAuthor(id);
  const operation = writeChain.then(async () => {
    cache = null;
    const all = await readAll();
    const idx = all.findIndex((n) => n.id === id);
    const now = Date.now();
    const next = idx >= 0
      ? all.map((note, index) => index === idx ? { ...note, body, touched: true, updatedAt: now } : note)
      : [{ id, title: dailyNoteTitle(id), body, touched: true, createdAt: now, updatedAt: now }, ...all];
    const bounded = next.sort((a, b) => (a.id < b.id ? 1 : -1)).slice(0, MAX_NOTES);
    await writeRaw(JSON.stringify(bounded));
    cache = bounded;
    return bounded.find(note => note.id === id);
  });
  writeChain = operation.then(() => undefined).catch(() => {});
  const saved = await operation;
  offerSavedNoteToArchive(backupAuthor, saved);
}

/** Append a block of text under a "## From chat" heading in the given note
 *  (defaults to today). Used by "Save reply to note" in the chat. */
export async function appendToDailyNote(id: string, block: string): Promise<void> {
  await appendDailyNoteBlock(id, block, { backup: true });
}

/** Explicit Agent note writes use the same local editor store, but never
 * forward notes to a model or schedule an archive backup as a side effect. */
export async function appendAgentDailyNote(id: string, block: string, isCurrent: () => Promise<boolean>): Promise<void> {
  if (id !== localDayKey() || !block.trim() || block.length > 8_000) throw new Error('Only a bounded append to today is supported here.');
  await appendDailyNoteBlock(id, block, { backup: false, isCurrent });
}

async function appendDailyNoteBlock(id: string, block: string, options: { backup: boolean; isCurrent?: () => Promise<boolean> }): Promise<void> {
  const backupAuthor = options.backup ? captureArchiveBackupAuthor(id) : null;
  // Read and append inside the serialized mutation. This prevents a pending
  // editor debounce from overwriting a newly saved chat response.
  const operation = writeChain.then(async () => {
    cache = null;
    const all = await readAll();
    const note = all.find((n) => n.id === id);
    const base = note?.body ?? `# ${dailyNoteTitle(id)}\n`;
    const stamp = new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const next = `${base.replace(/\s+$/, '')}\n\n## From chat · ${stamp}\n${block.trim()}\n`;
    const now = Date.now();
    const updated: DailyNote = note
      ? { ...note, body: next, touched: true, updatedAt: now }
      : { id, title: dailyNoteTitle(id), body: next, touched: true, createdAt: now, updatedAt: now };
    const bounded = [updated, ...all.filter((n) => n.id !== id)]
      .sort((a, b) => (a.id < b.id ? 1 : -1)).slice(0, MAX_NOTES);
    if (options.isCurrent && (!await options.isCurrent() || id !== localDayKey())) {
      throw new Error('Your session or local date changed before the note was saved.');
    }
    await writeRaw(JSON.stringify(bounded));
    if (options.isCurrent) {
      const raw = Platform.OS === 'web' ? localStorage.getItem(STORAGE_KEY) : await FileSystem.readAsStringAsync(notesPath);
      const verified: unknown = raw == null ? null : JSON.parse(raw);
      if (!Array.isArray(verified) || !verified.some(note => note?.id === id && note.body === next)) {
        throw new Error('Could not verify the saved note.');
      }
    }
    cache = bounded;
    return bounded.find(note => note.id === id);
  });
  writeChain = operation.then(() => undefined).catch(() => {});
  const saved = await operation;
  offerSavedNoteToArchive(backupAuthor, saved);
}

/** Execute the small, deterministic local note tool used by agentic chat.
 * The model never receives filesystem access; it can only request these
 * bounded operations through the app, which keeps the note directory private. */
export async function executeDailyNoteTool(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (args.action !== undefined && typeof args.action !== 'string') {
    return { error: true, message: 'Daily-note action must be text.' };
  }
  const action = args.action || 'read';
  if (action === 'list') {
    const notes = await listDailyNotes();
    return {
      ok: true,
      notes: notes.slice(0, 40).map(({ id, title, touched, updatedAt }) => ({ id, title, touched, updatedAt })),
    };
  }
  if (!['read', 'create', 'append', 'replace'].includes(action)) {
    return { error: true, message: `Unsupported daily-note action: ${action}.` };
  }
  if (args.date !== undefined && typeof args.date !== 'string') {
    return { error: true, message: 'Daily-note date must be text in YYYY-MM-DD format.' };
  }
  const id = args.date || localDayKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(id)) return { error: true, message: 'Use date format YYYY-MM-DD.' };
  const [year, month, day] = id.split('-').map(Number);
  const parsedDate = new Date(year, month - 1, day);
  if (parsedDate.getFullYear() !== year || parsedDate.getMonth() !== month - 1 || parsedDate.getDate() !== day) {
    return { error: true, message: 'Choose a real calendar date in YYYY-MM-DD format.' };
  }
  if (action === 'read') {
    try {
      const note = await getPersistedDailyNote(id);
      return note
        ? { ok: true, date: id, title: note.title, body: note.body, readbackVerified: true }
        : { ok: true, date: id, exists: false, readbackVerified: true };
    } catch {
      return { error: true, code: 'readback_failed', date: id, message: 'The stored daily note could not be read back.' };
    }
  }
  if (action === 'create') {
    const existed = await getDailyNote(id);
    const note = await getOrCreateNoteForDate(id);
    return { ok: true, date: id, title: note.title, body: note.body, created: !existed };
  }
  if (typeof args.content !== 'string' || !args.content.trim()) {
    return { error: true, message: 'Non-empty text content is required for note changes.' };
  }
  const content = args.content.trim();
  if (action === 'append') {
    try {
      await appendToDailyNote(id, content);
      const note = await getPersistedDailyNote(id);
      if (!note || !note.body.includes(content)) return { error: true, code: 'write_readback_mismatch', date: id, message: 'The saved daily note did not contain the requested text after a fresh storage read.' };
      return { ok: true, date: id, title: note.title, body: note.body, readbackVerified: true };
    } catch {
      return { error: true, code: 'write_or_readback_failed', date: id, message: 'The daily note could not be saved and verified.' };
    }
  }
  if (action === 'replace') {
    try {
      await saveDailyNoteBody(id, content);
      const note = await getPersistedDailyNote(id);
      if (!note || note.body !== content) return { error: true, code: 'write_readback_mismatch', date: id, message: 'The stored daily note did not match the replacement text after a fresh storage read.' };
      return { ok: true, date: id, title: note.title, body: note.body, readbackVerified: true };
    } catch {
      return { error: true, code: 'write_or_readback_failed', date: id, message: 'The daily note could not be saved and verified.' };
    }
  }
  return { error: true, message: `Unsupported daily-note action: ${action}` };
}

/** Get or create a note for an explicitly selected local-calendar date. */
export async function getOrCreateNoteForDate(id: string): Promise<DailyNote> {
  let result: DailyNote | null = null;
  const operation = writeChain.then(async () => {
    cache = null;
    const all = await readAll();
    result = all.find((n) => n.id === id) ?? null;
    if (result) return;
    const now = Date.now();
    result = { id, title: dailyNoteTitle(id), body: `# ${dailyNoteTitle(id)}\n\n## Notes\n- `, touched: false, createdAt: now, updatedAt: now };
    const bounded = [result, ...all].sort((a, b) => (a.id < b.id ? 1 : -1)).slice(0, MAX_NOTES);
    await writeRaw(JSON.stringify(bounded));
    cache = bounded;
  });
  writeChain = operation.then(() => undefined).catch(() => {});
  await operation;
  return result!;
}

export async function deleteDailyNote(id: string): Promise<void> {
  const operation = writeChain.then(async () => {
    cache = null;
    const all = await readAll();
    const next = all.filter((n) => n.id !== id);
    await writeRaw(JSON.stringify(next));
    cache = next;
  });
  writeChain = operation.then(() => undefined).catch(() => {});
  await operation;
}

/** Consecutive-day streak of *touched* notes, counting back from today (or from
 *  yesterday if today's note isn't touched yet, so the streak shows before the
 *  first edit of the day rather than reading 0). */
export function computeStreak(notes: DailyNote[]): number {
  const touched = new Set(notes.filter((n) => n.touched).map((n) => n.id));
  if (touched.size === 0) return 0;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let cursor = new Date(today);
  if (!touched.has(localDayKey(cursor))) {
    // Allow the streak to "hang" from yesterday until today is written.
    cursor.setDate(cursor.getDate() - 1);
    if (!touched.has(localDayKey(cursor))) return 0;
  }

  let streak = 0;
  while (touched.has(localDayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

/** Concatenate the last `days` notes (most recent first) into one prompt-ready
 *  block for the weekly digest. */
export async function recentNotesBlock(days: number): Promise<string> {
  const all = await listDailyNotes();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffKey = localDayKey(cutoff);
  const recent = all.filter((n) => n.id >= cutoffKey && n.touched);
  if (recent.length === 0) return '';
  return recent.map((n) => `=== ${n.title} ===\n${n.body.trim()}`).join('\n\n');
}


/** Replace the exact previewed local note. Unlike the writing screen’s legacy
 * helper this path does not schedule an archive backup. */
export async function applyKnowledgeNote(
  before: { id: string; text?: string; version: number }, text: string, isCurrent: () => Promise<boolean>,
): Promise<boolean> {
  const operation = writeChain.then(async () => {
    cache = null;
    const rows = [...await readAll()];
    const previous = rows.find(row => row.id === before.id);
    if (!previous || previous.updatedAt !== before.version || previous.body !== before.text ||
      !await isCurrent()) return false;
    const time = Math.max(Date.now(), previous.updatedAt + 1);
    const fresh = rows.map(row => row.id === before.id ? { ...row, body: text, touched: true, updatedAt: time } : row);
    const serialized = JSON.stringify(fresh);
    await writeRaw(serialized);
    const raw = Platform.OS === 'web' ? localStorage.getItem(STORAGE_KEY) : await FileSystem.readAsStringAsync(notesPath);
    if (raw !== serialized) throw Error('The exact note save could not be verified.');
    cache = fresh;
    return true;
  });
  writeChain = operation.then(() => undefined).catch(() => {});
  return operation;
}
