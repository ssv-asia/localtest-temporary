const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const root = 'features/daily-notes/';
function compile(file) {
  const path = root + file;
  const result = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    fileName: path, reportDiagnostics: true, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
    },
  });
  assert.equal(result.diagnostics.filter(x => x.category === ts.DiagnosticCategory.Error).length, 0, path);
  return result.outputText;
}
function moduleExports(file, deps) {
  const out = {};
  vm.runInNewContext(compile(file), { exports: out, require: name => deps[name], URLSearchParams });
  return out;
}
const { prepareDailyNoteBackup } = moduleExports('prepare-daily-note-backup.ts', {});
const sent = [], seenReads = [], kv = new Map();
const valid = 'a'.repeat(20), second = 'b'.repeat(20);
const draft = prepareDailyNoteBackup('2026-12-07', '# One\n\n**exact** draft');
assert.equal(draft.markdown, '# One\n\n**exact** draft');
assert.equal(prepareDailyNoteBackup('2026-02-29','note'), null);
assert.equal(prepareDailyNoteBackup('../../topic','note'), null);
assert.equal(prepareDailyNoteBackup('2026-12-07',' '), null);
const expectedPath = 'Daily Notes/2026-12-07.md';
assert.equal(draft.path, expectedPath);
let account = 'person@example.test', supports = true, responseStatus = 201, receipt, readback, transportError = false;
const goodReceipt = { ok:true,verified:true,createOnly:true,path:expectedPath,updatedAt:'2026-12-07T00:00:00Z' };
const { loadDailyBackupDestinations: load, rememberDailyBackupDestination: remember, saveDailyArchiveBackup: save, verifyDailyArchiveBackup: verify } =
  moduleExports('archive-backup.ts',{
    'expo-secure-store': {
      getItemAsync: async key => kv.get(key) ?? null,
      setItemAsync: async (key,value) => kv.set(key,value),
    },
    '@/lib/auth': {
      getSession: async () => account ? { email: account, token: 'test-token' } : null,
      getActiveToken: session => session?.token ?? '',
    },
    '@/lib/cloud-agent': { readManagedArchiveFile: async (token,id,path) => { seenReads.push({token,id,path}); return readback ?? {content:draft.markdown,truncated:false}; } },
    '@/lib/gateway-client': {
      resilientFetch: async (url, options, retries) => {
        sent.push({url,options,retries});
        if(transportError) throw Error('connection interrupted');
        if(url === '/v1/archives') return {
          ok: true, json: async () => ({
            archives:[{id:valid,name:'First',visibility:'private'},{id:second,name:'Second',visibility:'private'},
              {id:'c'.repeat(20),name:'Public',visibility:'public'},{id:'malformed',name:'Invalid',visibility:'private'}],
            ...(supports?{capabilities:{createOnlyPinnedWrite:true}}:{}),
          }),
        };
        return {status:responseStatus,json:async()=>receipt??goodReceipt};
      },
    },
  });
(async () => {
  let config = await load();
  assert.equal(config.enabled, true);
  assert.equal(config.archives.length, 2);
  assert.equal(config.remembered, null);
  await remember(account, second);
  config = await load(); assert.equal(config.remembered, second);
  account = 'someone-else@example.test'; config = await load(); assert.equal(config.remembered, null);
  await remember(account, valid);
  await assert.rejects(()=>remember('person@example.test', null),/current account/);
  account = 'person@example.test'; config=await load(); assert.equal(config.remembered, second);
  await remember(account,null); config=await load(); assert.equal(config.remembered,null);
  supports=false; config = await load(); assert.equal(config.enabled,false);

  const input = { account, id: valid, draft, supported: true };
  let count = sent.length;
  assert.equal(await save({...input,supported:false}),'unsupported');
  assert.equal(await save({...input,account:'someone-else@example.test'}),'denied');
  assert.equal(await save({...input,account:''}),'denied');
  assert.equal(await save({...input,id:'invalid'}),'denied');
  assert.equal(await save({...input,draft:{...draft,path:'../../wrong.md'}}),'denied');
  assert.equal(await save({...input,draft:{...draft,markdown:'🙂'.repeat(24_001)}}),'too_large');
  assert.equal(await save({...input,draft:{...draft,markdown:'broken\ud800'}}),'too_large');
  assert.equal(sent.length,count);

  assert.equal(await save(input),'verified');
  assert.equal(sent.length,++count);
  assert.equal(sent.at(-1).url,'/v1/archives/'+valid+'/file?path=Daily+Notes%2F2026-12-07.md');
  assert.equal(sent.at(-1).options.method,'POST');
  assert.equal(sent.at(-1).retries.singleAttempt,true);
  assert.equal(sent.at(-1).options.body,JSON.stringify({content:draft.markdown,createOnly:true}));

  responseStatus=409; assert.equal(await save(input),'conflict'); assert.equal(sent.length,++count);
  responseStatus=405; assert.equal(await save(input),'unsupported'); assert.equal(sent.length,++count);
  responseStatus=403; assert.equal(await save(input),'denied'); assert.equal(sent.length,++count);
  responseStatus=502; assert.equal(await save(input),'unknown'); assert.equal(sent.length,++count);
  responseStatus=201; receipt={...goodReceipt,path:'elsewhere'}; assert.equal(await save(input),'unknown'); assert.equal(sent.length,++count);
  receipt={...goodReceipt,verified:false}; assert.equal(await save(input),'unknown'); assert.equal(sent.length,++count);
  transportError=true; assert.equal(await save(input),'unknown'); assert.equal(sent.length,++count); transportError=false;
  assert.ok(sent.every(req=>req.options.method!=='PUT'));

  assert.equal(await verify(account,valid,draft),true);
  readback={content:draft.markdown,truncated:true}; assert.equal(await verify(account,valid,draft),false);
  assert.equal(seenReads.at(-1).path,draft.path);
  assert.equal(sent.length,count);

  const writer=fs.readFileSync(root+'note-writer.tsx','utf8'), screen=fs.readFileSync(root+'archive-backup-screen.tsx','utf8');
  compile('note-writer.tsx'); compile('archive-backup-screen.tsx');
  assert.match(writer,/Platform\.OS === 'ios' && isViewingToday && noteId/);
  assert.match(screen,/onPress: \(\) => \{ void backup\(\); \}/);
  assert.match(screen,/setUnknown\(true\)/);
  assert.match(screen,/Check exact saved copy/);
  assert.match(screen,/att(em|EM)pts\.current\.has\(selection\.id\)/);
  console.log('PASS iOS Daily Note backup: archive choice and account-scoped preference, explicit create-only request, exact receipt, conservative conflict and unknown status, read-only confirmation, no legacy PUT.');
})().catch(error => { console.error(error); process.exitCode=1; });
