const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const files = [
  'features/daily-notes/archive-backup-auto.ts', 'features/daily-notes/archive-backup-screen.tsx',
  'features/daily-notes/archive-backup.ts', 'lib/daily-notes.ts', 'features/daily-notes/prepare-daily-note-backup.ts',
];
function transpile(file) {
  const { outputText, diagnostics } = ts.transpileModule(fs.readFileSync(file,'utf8'), {
    reportDiagnostics: true, fileName: file, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
    },
  });
  assert.equal(diagnostics.filter(x => x.category === ts.DiagnosticCategory.Error).length, 0, file);
  return outputText;
}
const code = files.map(transpile);
const prepare = {};
vm.runInNewContext(code[4], { exports: prepare });
const src = fs.readFileSync('lib/daily-notes.ts','utf8');
assert.equal((src.match(/const saved = await operation;\s*offerSavedNoteToArchive\(backupAuthor, saved\);/g) || []).length, 2);
assert.match(src, /if \(Platform\.OS !== 'ios' \|\| id !== localDayKey\(\)\) return null;/);
const kv = new Map(), timers = new Map(), transmitted = [], examined = [];
const id = 'a'.repeat(20);
let uid = 0, enabled = true, user = 'first@example.test', result = 'verified', exact = false, holdSet = null;
const account = user;
const note = (day, body='Saved Markdown') => ({ id: '2026-12-' + String(day).padStart(2, '0'), body, touched: true });
const mocks = {
  '@/lib/auth': { getSession: async () => ({ email: user }) },
  './prepare-daily-note-backup': prepare,
  'expo-secure-store': {
    getItemAsync: async k => kv.get(k) ?? null,
    setItemAsync: async (k,v) => { if(holdSet) await holdSet(k,v); kv.set(k,v); },
  },
  './archive-backup': {
    loadDailyBackupDestinations: async () => ({ account: user, enabled, archives: [{id}] }),
    saveDailyArchiveBackup: async input => {
      if (!await input.allowStart()) return 'cancelled';
      const month = JSON.parse(kv.get('expert_ai_daily_receipt_' + id + '_2026-12'));
      assert.equal(month.days[input.draft.path.slice(-5,-3)], 'attempted', 'fence must appear before transport');
      transmitted.push(input);
      return result;
    },
    verifyDailyArchiveBackup: async (...args) => { examined.push(args); return exact; },
  },
};
function instantiate() {
  const exp = {};
  vm.runInNewContext(code[0], {
    exports: exp, require: name => mocks[name],
    setTimeout(fn) { const t=++uid; timers.set(t,fn);return t; },
    clearTimeout(t) { timers.delete(t); },
  });
  return exp;
}
async function flush() {
  for(const [n,fn] of timers) { timers.delete(n); fn(); }
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
}
(async () => {
  const svc = instantiate();
  const take = (day, body, savedAt=Date.now()+5000) => svc.queueDailyBackupAfterLocalSave(account,savedAt,note(day,body));
  await take(7); await flush(); assert.equal(transmitted.length,0);
  await svc.setDailyBackupOptIn(account,id);
  await take(7,'before consent',0); await flush(); assert.equal(transmitted.length,0);
  await take(7,'early draft'); await take(7,'latest exact'); await flush();
  assert.equal(transmitted.length,1);
  assert.equal(transmitted[0].draft.markdown,'latest exact');
  await take(7,'later edit stays local'); await flush(); assert.equal(transmitted.length,1);

  await take(8); enabled=false; await flush(); assert.equal(transmitted.length,1); enabled=true;
  await take(8); await svc.setDailyBackupOptIn(account,null); await flush(); assert.equal(transmitted.length,1);
  await svc.setDailyBackupOptIn(account,id);
  await take(8); user='second@example.test'; await flush(); assert.equal(transmitted.length,1);
  assert.equal(await svc.getDailyBackupOptIn(account),null); user=account;

  result='unknown'; await take(8); await flush();
  assert.equal(transmitted.length,2); assert.equal(examined.length,1);
  assert.equal(await svc.getDailyBackupReceipt(account,id,prepare.prepareDailyNoteBackup(note(8).id,'x').path),'uncertain');
  await take(8,'edited'); await flush(); assert.equal(transmitted.length,2);
  await instantiate().queueDailyBackupAfterLocalSave(account,Date.now()+5000,note(8,'retry after restart')); await flush();
  assert.equal(transmitted.length,2);

  result='conflict'; exact=true; await take(9); await flush();
  assert.equal(transmitted.length,3);
  const candidates = await svc.previewHistoricalDailyBackups(account,id,[...Array.from({length:20},(_,i)=>note(25-i)),note(7),note(8)]);
  assert.equal(candidates.length,12);
  assert.equal(transmitted.length,3, 'preview never writes');
  assert.ok(!candidates.some(d=>d.path.endsWith('-07.md') || d.path.endsWith('-08.md') || d.path.endsWith('-09.md')));

  let entered, release; const writeStarted=new Promise(resolve=>{entered=resolve;});
  holdSet=async (k,v)=>{ if(!k.includes('receipt')||!v.includes('attempted'))return;
    entered(); await new Promise(resolve=>{release=resolve;}); };
  const running=svc.runHistoricalDailyBackup(account,id,candidates);
  await writeStarted;
  assert.equal(svc.isHistoricalDailyBackupRunning(account,id),true);
  assert.equal((await svc.runHistoricalDailyBackup(account,id,candidates)).stopped,true);
  svc.stopHistoricalDailyBackup(account,id); release(); holdSet=null;
  assert.equal((await running).stopped,true);
  assert.equal(transmitted.length,3,'stop stops unsent writes');
  result='verified';
  const finished=await svc.runHistoricalDailyBackup(account,id,candidates.slice(0,2));
  assert.equal(finished.verified,2);
  assert.equal(transmitted.length,5);

  assert.match(fs.readFileSync(files[1],'utf8'),/Archive: .*Folder: Daily Notes/);
  assert.match(fs.readFileSync(files[1],'utf8'),/This does not copy existing history or run with the app closed/);
  console.log('PASS iOS opt-in Daily Note backup: local write independence, consent and destination, coalescing, capabilities, readback, durable deduplication, bounded preview, stop, and account isolation.');
})().catch(error=>{console.error(error); process.exitCode=1;});
