/**
 * Bounded Expert AI profile for OpenUI Lang (not an OpenUI SDK or full parser).
 * https://www.openui.com/docs/openui-lang/specification
 * One fixed layout, literal text and no actions, links, expressions, or fetches.
 */
const LANG = 'expert-openui-v1';
const LEGACY_LANG = 'openui';
const CLOSE = '\x60\x60\x60';
const MAX_BLOCK = 1800;
const label = '([a-zA-Z][a-zA-Z0-9_]{0,23})';
const literal = '("(?:[^"\\\\\u0000-\u001f]|\\\\["\\\\/bfnrt]|\\\\u[0-9a-fA-F]{4})*")';
const headerRx = new RegExp('^' + label + ' = CardHeader\\(' + literal + '(?:, ' + literal + ')?\\)$');
const rowRx = new RegExp('^' + label + ' = TextContent\\(' + literal + '\\)$');

export type OpenUiCard = { title: string; subtitle?: string; rows: string[] };

export const ENABLE_NATIVE_OPENUI = process.env.EXPO_PUBLIC_EXPERT_OPENUI !== '0';

export const NATIVE_OPENUI_INSTRUCTION = [
  'Start with a complete ordinary answer. Only for a useful compact comparison or checklist, optionally append one fenced expert-openui-v1 block AFTER all text.',
  'Use exactly this OpenUI Lang subset (max four TextContent rows; only JSON string literals, no URLs, actions, or other components):',
  CLOSE + LANG,
  'root = Stack([title, first, second])',
  'title = CardHeader("Quick comparison", "Optional subtitle")',
  'first = TextContent("First option: main benefit")',
  'second = TextContent("Second option: main benefit")',
  '\x60\x60\x60',
  'Omit the block for ordinary prose, citations-only answers, or tool results. Never put unique essential information only in the card.',
].join('\n');

function readLiteral(encoded: string, cap: number): string | null {
  try {
    const v = JSON.parse(encoded);
    if (typeof v !== 'string' || !v.trim() || v.length > cap || /[\u0000-\u001f\u007f-\u009f]/.test(v)) return null;
    return v;
  } catch { return null; }
}

export function parseOpenUiBlock(source: string): OpenUiCard | null {
  if (source.length > MAX_BLOCK) return null;
  const [root, ...statements] = source.trim().split(/\r?\n/);
  const found = /^root = Stack\(\[([a-zA-Z][a-zA-Z0-9_, ]{0,128})\]\)$/.exec(root);
  if (!found) return null;
  const ids = found[1].split(', ');
  if (ids.length < 2 || ids.length > 5 || statements.length !== ids.length ||
      ids.includes('root') || new Set(ids).size !== ids.length ||
      ids.some(id => !/^[a-zA-Z][a-zA-Z0-9_]{0,23}$/.test(id))) return null;
  const components = new Map<string, { kind: 'header' | 'row'; text: string; subtitle?: string }>();
  for (const raw of statements) {
    const line = raw.trim();
    const header = headerRx.exec(line);
    const row = header ? null : rowRx.exec(line);
    const match = header ?? row;
    if (!match || components.has(match[1])) return null;
    const text = readLiteral(match[2], header ? 90 : 200);
    const subtitle = match[3] ? readLiteral(match[3], 120) : undefined;
    if (!text || subtitle === null) return null;
    components.set(match[1], { kind: header ? 'header' : 'row', text, subtitle });
  }
  const ordered = ids.map(id => components.get(id));
  const [title, ...rows] = ordered;
  if (!title || title.kind !== 'header' || rows.some(r => r?.kind !== 'row')) return null;
  return { title: title.text, subtitle: title.subtitle, rows: rows.map(r => r!.text) };
}

export function requestsOpenUiSource(prompt: string): boolean {
  const text = String(prompt || '').slice(0, 2500);
  return /\b(?:openui(?:\s+lang)?|expert-openui-v1|cardheader|textcontent|stack\s*\(\s*\[)\b/i.test(text)
    && /\b(?:code|source|syntax|markup|snippet|fence|program|debug|parser|grammar|implementation)\b/i.test(text);
}

/** Render only a terminal assistant card, never executable content. */
export function splitOpenUiAnswer(source: string, streaming: boolean, preserveSource = false): { text: string; card?: OpenUiCard } {
  if (preserveSource) return { text: source };
  // Track Markdown's enclosing fence. A reserved fence shown inside a
  // four-backtick code sample is still just code, not a native card.
  const fences = /^ {0,3}(\x60{3,}|~{3,})([^\r\n]*)(?:\r?\n|$)/gm;
  type Candidate = { start: number; bodyStart: number; lang: string; closeAt: number | null; end: number };
  let active: { mark: string; length: number; candidate?: Candidate } | null = null;
  let last: Candidate | undefined;
  let match: RegExpExecArray | null;
  while ((match = fences.exec(source))) {
    const mark = match[1][0];
    const info = match[2].trim().toLowerCase();
    if (active) {
      if (active.mark !== mark || match[1].length < active.length || info) continue;
      if (active.candidate) {
        active.candidate.closeAt = match.index;
        active.candidate.end = fences.lastIndex;
      }
      active = null;
      continue;
    }
    if (mark === '\x60' && info.includes('\x60')) continue;
    const canRender = mark === '\x60' && match[1].length === 3;
    // Some models put our exact identifier on the first line of an unlabeled
    // Markdown fence. Do not auto-detect unmarked code or nonterminal fences.
    const firstLine = canRender && !info
      ? /^[ \t]*expert-openui-v1[ \t]*(?:\r?\n|$)/i.exec(source.slice(fences.lastIndex))
      : null;
    const candidate = canRender && (info === LANG || info === LEGACY_LANG || firstLine)
      ? { start: match.index, bodyStart: fences.lastIndex + (firstLine?.[0].length ?? 0), lang: firstLine ? LANG : info, closeAt: null, end: source.length }
      : undefined;
    active = { mark, length: match[1].length, candidate };
    if (candidate) last = candidate;
  }
  if (!last || source.slice(last.end).trim()) return { text: source };
  const plain = source.slice(0, last.start).trimEnd();
  const block = source.slice(last.bodyStart, last.closeAt ?? source.length);
  const reserved = last.lang === LANG;
  const resemblesCard = /^\s*root\s*=\s*Stack\s*\(/m.test(block)
    || (/^\s*[a-zA-Z]\w*\s*=\s*CardHeader\s*\(/m.test(block) && /^\s*[a-zA-Z]\w*\s*=\s*TextContent\s*\(/m.test(block));
  if (!reserved && !resemblesCard && !(streaming && !block.trim())) return { text: source };
  if (streaming) return { text: plain };
  const card = last.closeAt !== null ? parseOpenUiBlock(block) : null;
  return card
    ? { text: plain, card }
    : { text: plain || 'I couldn’t display this card. Ask me to show it as plain text.' };
}
