const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function compile(path) {
  const exports = {};
  new Function('require', 'exports', ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText)(require, exports);
  return exports;
}
const { projectMath } = compile('features/writing/project-math.ts');
const { renderEquation } = compile('features/writing/render-equation.ts');

(async () => {
  const raw = [
    'Say $x^2$ and **\\(\\frac{1}{2}\\)**.',
    'Costs $5 and $10. Escaped \\$x$.',
    'Inline code '+String.fromCharCode(96)+'$z^2$'+String.fromCharCode(96),
    '~~~text',
    '$w^2$',
    '~~~',
    '$$',
    '\\int_0^1 x^2\\,dx = \\frac{1}{3}',
    '$$',
    '- [ ] task after math',
    '\\[\\begin{aligned}a&=b\\\\c&=d\\end{aligned}\\]',
    '[link](https://example.test/$v^2$)',
  ].join('\n');
  const note = projectMath(raw);
  assert.equal(note.text.split('\n').length, raw.split('\n').length);
  assert.equal(note.text.split('\n')[9], raw.split('\n')[9]);
  assert.equal(note.text.split('\n')[1], raw.split('\n')[1]);
  assert.equal(note.text.split('\n')[2], raw.split('\n')[2]);
  assert.equal(note.text.split('\n')[4], raw.split('\n')[4]);
  assert.equal(note.text.split('\n')[11], raw.split('\n')[11]);
  assert.equal(note.spans.size, 4);
  const archive = projectMath(raw,true);
  const { lexer } = await import('marked');
  const nodes = lexer(archive.text);
  assert.equal(nodes.filter(x => x.type === 'code' && x.lang === 'expert-math').length, 2);
  const inline = (xs) => xs.flatMap(x => x.type === 'image' ? [x.href] : inline(x.tokens ?? []));
  assert.equal(inline(nodes).filter(x => archive.spans.has(x)).length, 2);
  for (const math of note.spans.values()) {
    const svg = renderEquation(math.latex,math.display);
    assert.ok(svg?.w > 0 && svg?.h > 0);
    assert.match(svg.xml,/<svg\b[\s\S]*?<path\b/);
    assert.doesNotMatch(svg.xml, /<a\b|<image\b|<script\b|merror/i);
  }
  assert.equal(renderEquation('\\undefinedcommand{x}',false),null);
  assert.equal(renderEquation('\\href{https://example.test}{x}',false),null);
  assert.equal(renderEquation('x'.repeat(1601), true),null);
  const app = fs.readFileSync('app/simple-chat.tsx','utf8');
  assert.match(app,/function DocumentMarkdownPreview[\s\S]*?projectMath\(text/);
  assert.match(app,/function AssistantMarkdown[\s\S]*?attachMarkdownMath/);
  const agent = fs.readFileSync("features/agent/hooks/use-stable-markdown.tsx","utf8");
  assert.match(agent,/!isStreaming \? projectMath\(markdownSource, true\) : null/);
  const notes = fs.readFileSync('features/daily-notes/note-markdown.tsx','utf8');
  assert.match(notes,/projectMath\(body\)[\s\S]*?<MathEquation/);
  console.log('PASS shared math preview: actual offline SVG for inline, integral, fraction, and aligned equations; source lines, code, currency, bad inputs, and links preserved.');
})().catch(err => { console.error(err); process.exitCode=1; });

