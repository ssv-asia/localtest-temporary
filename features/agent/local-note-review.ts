const thresholdCommand = /^(?:(?:please\s+)?(?:list|show|find|review)(?:\s+me)?\s+)?(?:all\s+)?(?:my\s+|the\s+)?(?:local\s+)?daily notes\s+(?:with\s+)?(?:over|more than|longer than|exceeding)\s+([0-9]+)\s+words?[.!?]?$/i;
export const MAX_REVIEW_RESULTS = 40;
const MAX_WORD_THRESHOLD = 10_000;
const MAX_SCAN_CHARACTERS = 2_000_000;
const MAX_NOTE_CHARACTERS = 96_000;
const MAX_COPY_CHARACTERS = 64_000;
type Note = { id: string; title: string; body: string };
export type LocalNoteMatch = Note & { words: number };
export type LocalNoteReview = { matches: LocalNoteMatch[]; total: number; partial: boolean };

export function parseLocalNoteReview(input: string): { threshold: number | null } | null {
  const text = input.trim();
  const threshold = thresholdCommand.exec(text)?.[1]
    ?? /^\/daily-notes\s+(?:over\s+)?([0-9]+)(?:\s+words?)?$/i.exec(text)?.[1];
  if (!threshold) return /^\/daily-notes(?:\s|$)/i.test(text) ? { threshold: null } : null;
  const number = Number(threshold);
  return { threshold: Number.isSafeInteger(number) && number >= 0 && number <= MAX_WORD_THRESHOLD ? number : null };
}

function countWords(note: Note) {
  const withoutBoilerplate = note.body.split(/\r?\n/).filter(line => {
    const heading = /^\s*#{1,6}\s+(.+?)\s*$/.exec(line)?.[1]?.trim();
    return !heading || (heading !== note.title && !['Focus', 'Notes', 'Carried over'].includes(heading));
  }).join('\n').replace(/!?\[([^\]\r\n]*)\]\([^\r\n)]+\)/g, '$1').replace(/https?:\/\/[^\s<>]+/gi, '');
  return withoutBoilerplate.match(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu)?.length ?? 0;
}

export function reviewLocalNotes(notes: readonly Note[], threshold: number): LocalNoteReview {
  if (!Number.isSafeInteger(threshold) || threshold < 0 || threshold > MAX_WORD_THRESHOLD) throw Error('Choose a threshold from 0 to 10,000 words.');
  const matches: LocalNoteMatch[] = [];
  const used = new Set<string>();
  let total = 0;
  let characters = 0;
  let partial = false;
  for (const note of notes.slice(0, 400)) {
    if (!note || !/^\d{4}-\d{2}-\d{2}$/.test(note.id) || typeof note.title !== 'string' || typeof note.body !== 'string' || used.has(note.id)) continue;
    used.add(note.id);
    if (note.body.length > MAX_NOTE_CHARACTERS || (characters += note.body.length) > MAX_SCAN_CHARACTERS) {
      partial = true; continue;
    }
    const words = countWords(note);
    if (words <= threshold) continue;
    total++;
    if (matches.length < MAX_REVIEW_RESULTS) matches.push({ ...note, words });
  }
  return { matches, total, partial: partial || notes.length > 400 };
}

/** User-selected, exact Markdown only. Never pass this result to Agent history. */
export function selectedNoteMarkdown(matches: readonly LocalNoteMatch[], ids: readonly string[]): string | null {
  const chosen = new Set(ids);
  const parts: string[] = [];
  let length = 0;
  for (const note of matches) {
    if (!chosen.has(note.id)) continue;
    length += note.body.length + (parts.length ? 7 : 0);
    if (length > MAX_COPY_CHARACTERS) return null;
    parts.push(note.body);
  }
  return parts.length ? parts.join('\n\n---\n\n') : null;
}
