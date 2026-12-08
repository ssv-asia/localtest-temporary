export const OWL_NAME_STORAGE_KEY = 'expert-ai.android.owl-name.v1';
export const OWL_NAME_MAX = 18;
export const OWL_NAME_INPUT_MAX = 96;

type GraphemeSegmenter = new (locale?: string, options?: { granularity: 'grapheme' }) => {
  segment(text: string): Iterable<{ segment: string }>;
};

// Older Hermes builds don't expose Intl.Segmenter. Keep common combining,
// flag, emoji modifier and joined-emoji sequences intact in that case.
function fallbackSegments(value: string): string[] {
  const result: string[] = [];
  let previous = 0;
  let regionalRun = 0;
  for (const character of Array.from(value)) {
    const point = character.codePointAt(0)!;
    const regional = point >= 0x1f1e6 && point <= 0x1f1ff;
    const extending = /\p{Mark}/u.test(character) || point === 0x200d
      || (point >= 0x1f3fb && point <= 0x1f3ff)
      || (point >= 0xe0020 && point <= 0xe007f);
    if (result.length && (extending || previous === 0x200d || (regional && regionalRun % 2 === 1))) {
      result[result.length - 1] += character;
    } else {
      result.push(character);
    }
    regionalRun = regional ? regionalRun + 1 : 0;
    previous = point;
  }
  return result;
}

export function cleanOwlName(value: string): string {
  // Bound code points before segmenting. Preserve joiners used by real writing
  // systems and emoji, but remove controls, bidi formatting and lone surrogates.
  const bounded = Array.from(value.slice(0, OWL_NAME_INPUT_MAX * 2)).slice(0, OWL_NAME_INPUT_MAX)
    .filter((point) => !/^[\ud800-\udfff]$/.test(point)).join('');
  const clean = bounded.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ').trim().normalize('NFC');
  if (!clean) return '';
  const ctor = typeof Intl === 'undefined'
    ? undefined : (Intl as typeof Intl & { Segmenter?: GraphemeSegmenter }).Segmenter;
  if (ctor) {
    try {
      return Array.from(new ctor(undefined, { granularity: 'grapheme' }).segment(clean))
        .slice(0, OWL_NAME_MAX).map(({ segment }) => segment).join('').trim();
    } catch { /* Older native runtime: use the bounded fallback. */ }
  }
  return fallbackSegments(clean).slice(0, OWL_NAME_MAX).join('').trim();
}