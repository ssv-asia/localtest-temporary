const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const read = p => fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n');
const mod = {};
new Function('exports', ts.transpileModule(read('features/agent/local-note-review.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText)(mod);
const { parseLocalNoteReview: parse, reviewLocalNotes: review, selectedNoteMarkdown: pick } = mod;
assert.deepEqual(parse('Please list my local daily notes over 300 words.'), { threshold: 300 });
assert.deepEqual(parse('daily notes with more than 500 words'), { threshold: 500 });
assert.deepEqual(parse('/daily-notes 0'), { threshold: 0 });
assert.deepEqual(parse('/daily-notes -50'), { threshold: null });
assert.deepEqual(parse('/daily-notes 10001'), { threshold: null });
assert.equal(parse('Write me a summary of my daily notes'), null);

const scratch = { id:'2026-12-09', title:'Wednesday, 9 Dec 2026', body:'# Wednesday, 9 Dec 2026\r\n\r\n## Focus\r\n- [ ]\r\n## Notes\r\n café लिपि and [a link](https://example.test/the/url)  \r\n' };
const other = { id:'2026-12-08', title:'Tuesday', body:'# Tuesday\n\nsecond note\n' };
const empty = { id:'2026-12-07', title:'Monday', body:'# Monday\n## Focus\n- [ ]\n## Notes\n' };
const res = review([scratch,other,empty],3);
assert.deepEqual(res.matches.map(n=>[n.id,n.words]), [['2026-12-09',5]]);
assert.equal(review([scratch],5).total,0,'strict over, never includes exact threshold');
assert.equal(review([empty],0).total,0,'does not count boilerplate');
assert.equal(pick(res.matches,[scratch.id]),scratch.body,'copies exact whitespace');
assert.equal(pick(res.matches,[other.id]),null,'can copy only explicit offered matches');
assert.equal(pick([{...scratch,body:'a'.repeat(64001)}],[scratch.id]),null,'caps copied Markdown');
assert.equal(review([{...scratch,body:'a'.repeat(96001)}],0).partial,true);
assert.equal(review(Array.from({length:50},(_,i)=>({...scratch,id:'2026-12-'+String(i).padStart(2,'0')})),0).matches.length,40);
assert.throws(()=>review([], -1), /threshold/);

const sheet = read('features/agent/local-note-review-sheet.tsx');
assert.equal((sheet.match(/listDailyNotes\(/g)??[]).length,2);
assert.match(sheet,/verifySource:async\(\)=>\{\s*const fresh=await listDailyNotes\(\);\s*return notes.every/);
assert.match(sheet,/embedded \? body : <Modal/);
assert.match(sheet,/More than how many words/);
assert.match(sheet,/if \(!await isCurrent\(\)\)[\s\S]*?await listDailyNotes\(\)[\s\S]*?if \(!await isCurrent\(\)\)/);
assert.match(sheet,/Review notes on this device[\s\S]*?void reveal\(\)/);
assert.match(sheet,/!preview \|\| !markdown\) return;[\s\S]*?await Clipboard.setStringAsync\(markdown\)/);
assert.doesNotMatch(sheet,/resilientFetch|setDraft|saveDailyArchiveBackup|AsyncStorage/);
assert.match(sheet,/state !== 'active'\) onClose\(\)/);
const agent = read('features/agent/components/agent-chat-gateway-runtime.tsx');
const simple = read('app/simple-chat.tsx');
assert.match(agent,/const noteReview = parseLocalNoteReview\(text\);[\s\S]*?setLocalNoteReview\(\{ token, chat: chat.id, threshold: noteReview.threshold \}\);\s*return;/);
assert.match(simple,/const noteReview = Platform.OS === 'ios' \? parseLocalNoteReview\(raw\)[\s\S]*?setLocalNoteReview[\s\S]*?return;\s*\}\s*flushArchiveEditor\(\)/);
assert.match(simple,/localNoteReview && taskViewFocused && appLockChecked && !isLocked/);
console.log('PASS local Daily Notes review: iOS Simple/Agent entry, strict word-count filter, exact selected copy, explicitly confirmed private export, no model or automatic upload.');
