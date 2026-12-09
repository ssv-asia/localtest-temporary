import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const engine = mathjax.document('', {
  InputJax: new TeX({ packages: ['base', 'ams'], maxBuffer: 2400, maxMacros: 250,
    formatError: (_jax: unknown, error: unknown) => { throw error; } }),
  OutputJax: new SVG({ fontCache: 'none', internalSpeechTitles: false }),
});
export type Equation = { xml: string; w: number; h: number };
const cache = new Map<string, Equation | null>();

export function renderEquation(latex: string, display: boolean): Equation | null {
  const key = Number(display) + ':' + latex;
  if (cache.has(key)) return cache.get(key) ?? null;
  let result: Equation | null = null;
  if (latex.length <= 1600) {
    try {
      const root = engine.convert(latex, { display, em: 16, ex: 8 });
      const svg = adaptor.tags(root, 'svg')[0];
      const measures = svg && adaptor.getAttribute(svg, 'viewBox').split(/\s+/).map(Number);
      if (measures?.length === 4 && measures.every(Number.isFinite) && measures[2] > 0 && measures[3] > 0) {
        const xml = adaptor.outerHTML(svg);
        if (xml.length <= 85000 && !/merror|<(?:a|image|script|foreignObject)\b/i.test(xml)) {
          result = { xml, w: measures[2] / 1000, h: measures[3] / 1000 };
        }
      }
    } catch { /* Show the original formula rather than a broken glyph or empty region. */ }
  }
  if (cache.size >= 100) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}
