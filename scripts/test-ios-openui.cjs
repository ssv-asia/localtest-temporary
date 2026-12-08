const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const source = fs.readFileSync('features/openui/contract.ts', 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
new (require('node:vm').Script)('(function(exports, process){' + js + '})')
  .runInThisContext()(mod.exports, { env: {} });
const { splitOpenUiAnswer, parseOpenUiBlock, ENABLE_NATIVE_OPENUI, NATIVE_OPENUI_INSTRUCTION, requestsOpenUiSource } = mod.exports;
const fence = '\x60\x60\x60';
const prose = 'Use a savings goal and compare the trade-offs.';
const valid = [
  'root = Stack([title, first, second])',
  'title = CardHeader("Quick comparison", "Two choices")',
  'first = TextContent("Keep it simple")',
  'second = TextContent("Review it weekly")',
].join('\n');
const wrap = (text, code = valid) => text + '\n\n' + fence + 'expert-openui-v1\n' + code + '\n' + fence;
assert.equal(ENABLE_NATIVE_OPENUI, true);
assert.deepEqual(parseOpenUiBlock(valid), { title: 'Quick comparison', subtitle: 'Two choices', rows: ['Keep it simple', 'Review it weekly'] });
assert.equal(splitOpenUiAnswer(wrap(prose), true).text, prose);
assert.equal(splitOpenUiAnswer(wrap(prose), true).card, undefined);
assert.equal(splitOpenUiAnswer(wrap(prose), false).card.title, 'Quick comparison');
const unsupported = wrap(prose, valid.replace('TextContent', '@OpenUrl'));
assert.deepEqual(splitOpenUiAnswer(unsupported, false), { text: prose });
const ordinaryOpenUi = wrap(prose).replace('expert-openui-v1', 'openui');
assert.equal(splitOpenUiAnswer(ordinaryOpenUi, false).card.title, "Quick comparison");
assert.deepEqual(splitOpenUiAnswer(ordinaryOpenUi, false, true), { text: ordinaryOpenUi });
const literal = wrap(prose, 'root = Dashboard([example])');
assert.deepEqual(splitOpenUiAnswer(literal, false), { text: prose });
const unfinished = wrap(prose).slice(0, -3);
assert.deepEqual(splitOpenUiAnswer(unfinished, true), { text: prose });
assert.deepEqual(splitOpenUiAnswer(unfinished, false), { text: prose });
for (const bad of [
  valid.replace('first, second', 'first, first'),
  valid.replace('first, second', 'first, missing'),
  valid.replace('first = TextContent', 'first = Button'),
  valid.replace('first = TextContent', 'root = TextContent'),
  valid.replace('Keep it simple', '\\u0001'),
  valid + '\nunexpected = Query("remote")',
  valid.replace('Keep it simple', 'X'.repeat(201)),
  ' '.repeat(1801),
]) assert.equal(parseOpenUiBlock(bad), null, bad);
assert.equal(splitOpenUiAnswer(prose + '\n\n' + fence + 'javascript\nconst x = 42;\n' + fence, false).text.includes('const x = 42'), true);
assert.equal(splitOpenUiAnswer(wrap('', valid), false).card.title, 'Quick comparison');
assert.equal(splitOpenUiAnswer(wrap(prose) + '\nMore prose', false).text.endsWith('More prose'), true);
assert.equal(splitOpenUiAnswer(prose + '\n' + fence + 'openui-example', false).text.endsWith('openui-example'), true);
const screenshotBlock = [
  'root = Stack([title, first, second])',
  'title = CardHeader("Quick comparison", "Paper vs. digital notes")',
  'first = TextContent("Paper: Tangible, no battery, boosts recall")',
  'second = TextContent("Digital: Searchable, sync-able, easily shareable")',
].join('\n');
const screenshot = wrap(prose, screenshotBlock).replace('expert-openui-v1', 'OPENUI');
assert.deepEqual(splitOpenUiAnswer(screenshot, false, requestsOpenUiSource('compare paper and digital notes')), {
  text: prose, card: { title: 'Quick comparison', subtitle: 'Paper vs. digital notes',
    rows: ['Paper: Tangible, no battery, boosts recall', 'Digital: Searchable, sync-able, easily shareable'] },
});
assert.equal(splitOpenUiAnswer(screenshot, true).text, prose);
const invalidScreenshot = screenshot.replace('CardHeader', 'Action');
assert.deepEqual(splitOpenUiAnswer(invalidScreenshot, false), { text: prose });
assert.deepEqual(splitOpenUiAnswer(screenshot, false, requestsOpenUiSource('Show me the OpenUI source code')), { text: screenshot });
assert.equal(requestsOpenUiSource('compare paper and digital notes in a card'), false);
assert.equal(NATIVE_OPENUI_INSTRUCTION.includes(fence + 'expert-openui-v1\nroot = Stack'), true);
const otherOpenUi = wrap(prose, 'root = Dashboard([example])').replace('expert-openui-v1', 'openui');
assert.deepEqual(splitOpenUiAnswer(otherOpenUi, false), { text: otherOpenUi });
const nestedCode = prose + '\n\n' + fence + '\x60markdown\n' + screenshot + '\n' + fence + '\x60';
assert.deepEqual(splitOpenUiAnswer(nestedCode, false), { text: nestedCode });
const pencilProse = 'Graphite pencils can be erased; colored pencils are better for layering hues.';
const pencilBlock = [
  'root = Stack([title, first, second])',
  'title = CardHeader("Quick comparison", "Graphite vs. colored pencils")',
  'first = TextContent("Graphite: erasable, good for black‑and‑white sketching")',
  'second = TextContent("Colored: layers hues—harder to erase")',
].join('\n');
const firstLineMarker = (body, nl='\n') => pencilProse + nl + nl + fence + nl + 'expert-openui-v1' + nl + body.replace(/\n/g,nl) + nl + fence;
const expectedPencil = { text:pencilProse, card:{ title:'Quick comparison', subtitle:'Graphite vs. colored pencils', rows:['Graphite: erasable, good for black‑and‑white sketching','Colored: layers hues—harder to erase'] } };
assert.deepEqual(splitOpenUiAnswer(firstLineMarker(pencilBlock),false),expectedPencil);
assert.deepEqual(splitOpenUiAnswer(firstLineMarker(pencilBlock,'\r\n'),false),expectedPencil);
assert.deepEqual(splitOpenUiAnswer(firstLineMarker(pencilBlock),true),{text:pencilProse});
assert.deepEqual(splitOpenUiAnswer(firstLineMarker(pencilBlock.replace('TextContent','Button')),false),{text:pencilProse});
assert.deepEqual(splitOpenUiAnswer(firstLineMarker(pencilBlock),false,true),{text:firstLineMarker(pencilBlock)});
const unmarked = pencilProse + '\n' + fence + '\n' + pencilBlock + '\n' + fence;
const labeled = firstLineMarker(pencilBlock).replace(fence+'\n',fence+'text\n');
const nestedFirstLine = fence+'\x60markdown\n'+firstLineMarker(pencilBlock)+'\n'+fence+'\x60';
for (const code of [unmarked,labeled,nestedFirstLine,firstLineMarker(pencilBlock)+'\nMore prose']) assert.deepEqual(splitOpenUiAnswer(code,false),{text:code});
const chat = fs.readFileSync('app/simple-chat.tsx', 'utf8');
assert.match(chat, /Platform\.OS === 'ios' && ENABLE_NATIVE_OPENUI/);
assert.match(chat, /!opts\.document && !opts\.agentTask && !opts\.outputFormat/);
assert.match(chat, /onCopy\(display\.text\)/);
console.log('PASS iOS OpenUI: allowlisted grammar, streaming plain text, Markdown fallback, rejected actions/invalid blocks, ordinary copy and iOS feature gate.');
