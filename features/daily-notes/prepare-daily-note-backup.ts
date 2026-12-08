export function prepareDailyNoteBackup(noteId: string, body: string): { path: string; markdown: string } | null {
  // IDs are already local calendar dates; do not reinterpret them in UTC.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(noteId) || !body.trim()) return null;
  const date = new Date(noteId + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== noteId) return null;
  return { path: ['Daily Notes', noteId + '.md'].join('/'), markdown: body };
}
