const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const load = (p, requireMock = require) => {
  const exports = {};
  const output = ts.transpileModule(read(p), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('exports', 'require', output)(exports, requireMock);
  return exports;
};
const parse = load('features/agent/daily-note-intent.ts').parseAgentDailyNoteIntent;
for (const prompt of ['Open today\u2019s Daily Note', 'Please edit my daily note.', 'Create a new daily note for today', 'Start daily note']) {
  assert.deepEqual(parse(prompt), { kind: 'open' }, prompt);
}
assert.deepEqual(parse('Add to today\u2019s daily note: first line\nnext line'), { kind: 'append', content: 'first line\nnext line' });
assert.deepEqual(parse("Please append text to my today's daily note:  item "), { kind: 'append', content: 'item' });
assert.deepEqual(parse('Add to daily note:'), { kind: 'help' });
assert.deepEqual(parse('Add to daily note: ' + 'a'.repeat(8_001)), { kind: 'help' });
assert.deepEqual(parse('Delete my daily note'), { kind: 'help' });
assert.deepEqual(parse('Replace my daily note with super private information'), { kind: 'help' });
assert.equal(parse('What is a daily note?'), null);
assert.equal(parse('Add to my private archive: document'), null);

const files = new Map();
let committedWrites = 0;
let suppressCommit = false;
const notesPath = 'memory:///daily_notes_v1.json';
const fsMock = {
  documentDirectory: 'memory:///',
  getInfoAsync: async (p) => ({ exists: files.has(p) }),
  readAsStringAsync: async (p) => { if (!files.has(p)) throw new Error('no file'); return files.get(p); },
  writeAsStringAsync: async (p, body) => files.set(p, body),
  deleteAsync: async (p) => files.delete(p),
  copyAsync: async ({ from, to }) => files.set(to, files.get(from)),
  moveAsync: async ({ from, to }) => {
    if (to === notesPath) committedWrites++;
    if (!suppressCommit) files.set(to, files.get(from));
    files.delete(from);
  },
};
const notes = load('lib/daily-notes.ts', (id) => {
  if (id === 'react-native') return { Platform: { OS: 'ios' } };
  if (id === 'expo-file-system/legacy') return fsMock;
  throw new Error('Unexpected dependency, including backup or network path: ' + id);
});

async function main() {
  const today = notes.localDayKey();
  await assert.rejects(notes.appendAgentDailyNote(today, 'not committed', async () => false), /session or local date changed/);
  assert.equal(committedWrites, 0);
  await assert.rejects(notes.appendAgentDailyNote('2020-01-01', 'historical write denied', async () => true), /append to today/);
  await notes.appendAgentDailyNote(today, 'first\nline', async () => true);
  await notes.appendAgentDailyNote(today, 'second', async () => true);
  const body = JSON.parse(files.get(notesPath))[0].body;
  assert.match(body, /first\nline[\s\S]+second/);
  assert.equal(committedWrites, 2);
  suppressCommit = true;
  await assert.rejects(notes.appendAgentDailyNote(today, 'uncertain', async () => true), /no file|verify/);
  assert.equal(committedWrites, 3, 'write was attempted only once');
  const runtime = read('features/agent/components/agent-chat-gateway-runtime.tsx');
  assert.match(runtime, /if \(parseAgentDailyNoteIntent\(text\)\) \{[\s\S]*?No note action was queued/);
  assert.match(runtime, /localOnly: isDeviceAction/);
  assert.match(runtime, /dailyNote\?\.kind === 'append' \? 'Add text to today/);
  assert.match(runtime, /if \(message\.localOnly\) return \[\]/);
  assert.match(runtime, /if \(message\.localOnly\) \{[\s\S]*?retry this local action/);
  assert.match(runtime, /if \(!isDeviceAction\)\s*\{\s*await requireVerifiedIosAgentConsent\(pairedDispatch, false, token\)/);
  console.log('PASS iOS Agent Daily Notes: explicit local actions, exact readback, no stale/queued/retried write, no Cloud text or automatic archive backup.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
