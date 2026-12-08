export type EditorSelection = { start: number; end: number };
export type InlineFormat = 'bold' | 'italic';
export type EditorFont = 'default' | 'sans' | 'serif' | 'mono';
export type EditorView = { font: EditorFont; offset: number };
export const defaultEditorView: EditorView = { font: 'default', offset: 0 };
const fonts: EditorFont[] = ['default', 'sans', 'serif', 'mono'];
export const nextEditorFont = (font: EditorFont): EditorFont => fonts[(fonts.indexOf(font) + 1) % fonts.length];
export const adjustEditorSize = (size: number, delta: number): number => Math.max(-2, Math.min(6, size + delta));
export function toggleInline(text: string, selection: EditorSelection, kind: InlineFormat) {
  const start = Math.max(0, Math.min(text.length, Math.min(selection.start, selection.end)));
  const end = Math.max(start, Math.min(text.length, Math.max(selection.start, selection.end)));
  const marker = kind === 'bold' ? '**' : '_';
  const body = text.slice(start, end);
  const width = marker.length;
  const nearStart = start >= width && text.slice(start - width, start) === marker;
  const nearEnd = text.slice(end, end + width) === marker;
  if (nearStart && nearEnd) {
    return { text: text.slice(0, start - width) + body + text.slice(end + width), selection: { start: start - width, end: end - width } };
  }
  if (body.length > width * 2 && body.startsWith(marker) && body.endsWith(marker)) {
    const content = body.slice(width, -width);
    return { text: text.slice(0, start) + content + text.slice(end), selection: { start, end: start + content.length } };
  }
  return { text: text.slice(0, start) + marker + body + marker + text.slice(end), selection: { start: start + width, end: end + width } };
}

export function toggleLinePrefix(
  text: string,
  pos: number,
  kind: 'task' | 'heading' | 'bullet' | 'number' | 'quote',
): { text: string; caret: number } {
  pos = Math.max(0, Math.min(text.length, pos));
  const start = pos === 0 ? 0 : text.lastIndexOf('\n', pos - 1) + 1;
  let end = text.indexOf('\n', pos);
  if (end === -1) end = text.length;
  const line = text.slice(start, end);
  const indentMatch = line.match(/^\s*/);
  const indent = indentMatch ? indentMatch[0] : '';
  const rest = line.slice(indent.length);

  const prefixes: Record<typeof kind, string> = {
    task: '- [ ] ',
    heading: '## ',
    bullet: '- ',
    number: '1. ',
    quote: '> ',
  };
  // Strip any existing leading marker so toggles swap cleanly.
  const stripped = rest
    .replace(/^[-*+]\s*\[( |x|X)\]\s?/, '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .replace(/^>\s?/, '');

  const target = prefixes[kind];
  const already =
    (kind === 'task' && /^[-*+]\s*\[( |x|X)\]\s?/.test(rest)) ||
    (kind === 'heading' && /^#{1,6}\s+/.test(rest)) ||
    (kind === 'bullet' && /^[-*+]\s+/.test(rest) && !/^[-*+]\s*\[/.test(rest)) ||
    (kind === 'number' && /^\d+[.)]\s+/.test(rest)) ||
    (kind === 'quote' && /^>\s?/.test(rest));

  const newLine = already ? indent + stripped : indent + target + stripped;
  const newText = text.slice(0, start) + newLine + text.slice(end);
  const delta = newLine.length - line.length;
  return { text: newText, caret: Math.max(start, pos + delta) };
}

export type SelectionUnit = 'line' | 'paragraph';
export type SelectionAction = 'copy' | 'cut';
export function normalizeEditorSelection(text: string, span: EditorSelection): EditorSelection {
  const bound = (n: number) => Math.max(0, Math.min(text.length, n));
  return { start: bound(Math.min(span.start, span.end)), end: bound(Math.max(span.start, span.end)) };
}
function selectionLine(text: string, position: number): EditorSelection {
  const start = position === 0 ? 0 : text.lastIndexOf('\n', position - 1) + 1;
  const newline = text.indexOf('\n', position);
  const end = newline === -1 ? text.length : newline > start && text[newline - 1] === '\r' ? newline - 1 : newline;
  return { start, end };
}
export function expandEditorSelection(text: string, span: EditorSelection, unit: SelectionUnit): EditorSelection {
  const { start, end } = normalizeEditorSelection(text, span);
  const find = (position: number) => {
    const line = selectionLine(text, position);
    const separator = (item: EditorSelection) => {
      const body = text.slice(item.start, item.end).trim();
      return !body || /^#{1,6}(?:\s|$)|^(?:-{3,}|\*{3,}|_{3,})$/.test(body);
    };
    if (unit === 'line' || separator(line)) return line;
    let begin = line.start, finish = line.end;
    while (begin > 0) {
      const previous = selectionLine(text, begin - 1);
      if (separator(previous)) break;
      begin = previous.start;
    }
    while (finish < text.length) {
      const newline = text.indexOf('\n', finish);
      if (newline < 0) break;
      const next = selectionLine(text, newline + 1);
      if (separator(next)) break;
      finish = next.end;
    }
    return { start: begin, end: finish };
  };
  const first = find(start);
  if (start === end) return first;
  const last = find(end - 1);
  // Existing selections are never shrunk, including selected CRLF separators.
  return { start: Math.min(start, first.start), end: Math.max(end, last.end) };
}

export async function applyEditorClipboardAction(action: SelectionAction, text: string, selection: EditorSelection, io: {
  writeClipboard: (value: string) => Promise<boolean>;
  isCurrent: (text: string, selection: EditorSelection) => boolean;
  applyCut: (text: string, source: EditorSelection) => void;
}): Promise<'done' | 'empty' | 'changed' | 'failed'> {
  const span = normalizeEditorSelection(text, selection);
  if (span.start === span.end) return 'empty';
  try {
    if (!await io.writeClipboard(text.slice(span.start, span.end))) return 'failed';
  } catch { return 'failed'; }
  if (action === 'cut') {
    if (!io.isCurrent(text, span)) return 'changed';
    io.applyCut(text.slice(0, span.start) + text.slice(span.end), span);
  }
  return 'done';
}
