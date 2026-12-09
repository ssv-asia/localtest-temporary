export type MathSpan = { latex: string; source: string; display: boolean };

const tokenLimit = 160;
const expressionLimit = 1600;
const inlinePattern = /(\x60+)(.*?)\1|\\\((.*?)\\\)|(?<![\\$])\$(?![\s$])([^$\n]+?)\$(?![$\d])/g;

function escaped(text: string, at: number) {
  let i = at;
  while (i > 0 && text[i - 1] === '\\') i--;
  return (at - i) % 2 !== 0;
}

/** Read-only projection for preview. Keep line indices stable in notes so taps still edit the right task. */
export function projectMath(source: string, archive = false) {
  let prefix = 'expertmathslot';
  while (source.includes(prefix)) prefix += 'x';
  const spans = new Map<string, MathSpan>();
  const add = (latex: string, raw: string, display: boolean) => {
    if (!latex.trim() || latex.length > expressionLimit || spans.size >= tokenLimit) return null;
    const id = prefix + spans.size + 'end';
    spans.set(id, { latex, source: raw, display });
    return archive && display ? '~~~expert-math\n' + id + '\n~~~' : archive ? '![](' + id + ')' : id;
  };
  const lines = source.split('\n');
  let fence: { character: string; count: number } | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence.character && marker[1].length >= fence.count && !marker[2].trim()) fence = undefined;
      continue;
    }
    if (marker) {
      fence = {character: marker[1][0], count: marker[1].length};
      continue;
    }
    if (/^(?: {4}|\t)/.test(line)) continue;
    const trim = line.trim();
    const start = trim.startsWith('$$') ? '$$' : trim.startsWith('\\[') ? '\\[' : null;
    if (start) {
      const end = start === '$$' ? '$$' : '\\]';
      const first = trim.slice(2);
      let j = i;
      let raw = line;
      let math = first;
      if (!first.endsWith(end)) {
        while (j + 1 < lines.length && raw.length <= expressionLimit) {
          const next = lines[j + 1];
          if (/^ {0,3}(?:\x60{3,}|~{3,})/.test(next)) break;
          j++;
          raw += '\n' + next;
          math += '\n' + next.trimEnd();
          if (math.endsWith(end)) break;
        }
      }
      if (math.endsWith(end) && !escaped(math, math.length - 2)) {
        const slot = add(math.slice(0, -2), raw, true);
        if (slot) {
          lines[i] = slot;
          for (let k = i + 1; k <= j; k++) lines[k] = '';
          i = j;
          continue;
        }
      }
    }
    lines[i] = line.replace(inlinePattern, (raw, code, _codeBody, parens, dollar, at: number) => {
      if (code || escaped(line, at) || (dollar && escaped(line, at + raw.length - 1))) return raw;
      if (dollar && (dollar.trimEnd() !== dollar || (/\d/.test(dollar[0]) && !/[=+\-*/^_\\]/.test(dollar)))) return raw;
      // Never substitute within a Markdown destination, HTML tag, or autolink.
      const before = line.slice(0, at);
      if (before.lastIndexOf('](') > before.lastIndexOf(')') || before.lastIndexOf('<') > before.lastIndexOf('>')) return raw;
      return add(parens ?? dollar, raw, false) ?? raw;
    });
  }
  return {text: lines.join('\n'), spans, slots: new RegExp('(' + prefix + '\\d+end)', 'g')};
}
