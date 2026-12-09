const actions = ['archive_list_files', 'archive_search', 'archive_read', 'archive_edit_preview', 'archive_edit_confirm'] as const;
export type IosArchiveActionName = typeof actions[number];
export type IosArchiveAction =
  | { name: 'archive_list_files'; archiveId: string; folder?: string; limit: number }
  | { name: 'archive_search'; archiveId: string; query: string; limit: number }
  | { name: 'archive_read'; archiveId: string; path: string }
  | { name: 'archive_edit_preview'; archive: string; path: string; content: string }
  | { name: 'archive_edit_confirm' };
type Intent = { kind: 'list'; folder?: string } | { kind: 'search'; query: string } |
  { kind: 'read'; path: string } | { kind: 'preview'; path: string; content: string } |
  { kind: 'confirm' | 'cancel' | 'help' };

function record(input: unknown): input is Record<string, unknown> {
  return !!input && typeof input === 'object' && !Array.isArray(input);
}

export function parseIosArchiveDiscovery(body: unknown): IosArchiveActionName[] {
  if (!record(body) || body.available !== true || body.executionAvailable !== true ||
      !Array.isArray(body.archiveActions) || !record(body.archiveActionSchemas)) return [];
  const schemas = body.archiveActionSchemas;
  const advertised = body.archiveActions;
  return actions.filter(name => {
    if (!advertised.includes(name)) return false;
    const entry = schemas[name];
    if (!record(entry) || typeof entry.description !== 'string' || !entry.description.trim() ||
        !record(entry.inputSchema)) return false;
    return entry.inputSchema.type === 'object' && entry.inputSchema.additionalProperties === false;
  });
}

const safeValue = (s: string, max: number) => s.length > 0 && s.length <= max &&
  s.trim() === s && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s);
const relative = (s: string) => safeValue(s, 240) && !/[\\<>:`%]/.test(s) &&
  s.split('/').every(part => !!part && part.trim() === part && !part.startsWith('.'));
const file = (s: string) => relative(s) && /\.(?:md|mdx|markdown|txt)$/i.test(s);

export function parseIosArchiveIntent(raw: string, hadPreview: boolean): Intent | null {
  const text = raw.trim();
  if (/^confirm archive edit[.!]?$/i.test(text) || (hadPreview && /^confirm[.!]?$/i.test(text))) return { kind: 'confirm' };
  if (/^cancel archive edit[.!]?$/i.test(text) || (hadPreview && /^cancel[.!]?$/i.test(text))) return { kind: 'cancel' };
  const slash = /^\/archive(?=\s|$)\s*([\s\S]*)$/i.exec(text);
  const command = slash?.[1] ?? '';
  const list = /^(?:list(?: files)?)(?:[ \t]+([^\r\n]+))?$/i.exec(command);
  if (list) {
    const folder = list[1]?.trim();
    return !folder || relative(folder) ? { kind: 'list', ...(folder ? { folder } : {}) } : { kind: 'help' };
  }
  if (/^(?:please )?(?:list|show)(?: me)? (?:the )?files in (?:my |the |this |selected )?archive[.!?]?$/i.test(text)) return { kind: 'list' };
  const search = /^search[ \t]+([^\r\n]+)$/i.exec(command) ??
    /^(?:please )?search (?:my |the |this |selected )?archive for ([^\r\n]+)$/i.exec(text);
  if (search) {
    const query = search[1].trim();
    return safeValue(query, 200) && query.length >= 2 ? { kind: 'search', query } : { kind: 'help' };
  }
  const read = /^read[ \t]+([^\r\n]+)$/i.exec(command) ??
    /^(?:please )?read ([^\r\n]+) (?:in|from) (?:my |the |this |selected )?archive[.!?]?$/i.exec(text);
  if (read) {
    const path = read[1].trim();
    return file(path) ? { kind: 'read', path } : { kind: 'help' };
  }
  // Do not normalize the document. Keep everything after the command line
  // byte-for-byte as typed, including trailing Markdown spaces and newlines.
  const edit = /^[ \t]*\/archive[ \t]+edit[ \t]+([^\r\n]+)\r?\n([\s\S]*)$/i.exec(raw);
  if (edit) {
    const path = edit[1].trim();
    const content = edit[2];
    // Conservative code-unit cap; Gateway verifies the exact UTF-8 byte length.
    return file(path) && content.trim() && content.length <= 7_000 ? { kind: 'preview', path, content } : { kind: 'help' };
  }
  return slash ? { kind: 'help' } : null;
}

type SelectedArchive = { id: string; name: string; repoFullName?: string | null; visibility: string; source?: string };
export function selectedArchiveAction(intent: Intent, archive?: SelectedArchive): IosArchiveAction | null {
  if (!archive || !/^[a-f0-9]{20}$/.test(archive.id)) return null;
  switch (intent.kind) {
    case 'list': return { name: 'archive_list_files', archiveId: archive.id, folder: intent.folder, limit: 25 };
    case 'search': return { name: 'archive_search', archiveId: archive.id, query: intent.query, limit: 5 };
    case 'read': return { name: 'archive_read', archiveId: archive.id, path: intent.path };
    case 'preview': {
      const name = archive.repoFullName || archive.name;
      return archive.visibility === 'private' && archive.source === 'github-user' && safeValue(name, 240)
        ? { name: 'archive_edit_preview', archive: name, path: intent.path, content: intent.content } : null;
    }
    case 'confirm': return { name: 'archive_edit_confirm' };
    default: return null;
  }
}

const approvalFooter = /\n\nArchive approval code: `[a-f0-9]{24}`\s*$/;
export function archiveEditPreview(body: string, proposed: string): string | null {
  if (!approvalFooter.test(body) || body.length > 34_000) return null;
  const display = body.replace(approvalFooter, '');
  return display.includes('\n\n' + archiveResultForDisplay(proposed) + '\n\nNothing has changed yet.')
    ? display : null;
}

// Display a text-only representation so repo-controlled HTML, remote images,
// and links never render or fetch anything in the private chat.
export function archiveResultForDisplay(text: string): string {
  let backticks = 3;
  for (const group of text.match(/`+/g) ?? []) backticks = Math.max(backticks, group.length + 1);
  const fence = '`'.repeat(backticks);
  return fence + 'text\n' + text + '\n' + fence;
}
