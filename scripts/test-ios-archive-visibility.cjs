const fs = require('fs');
const ts = require('typescript');
const assert = require('node:assert/strict');
const load = (name, mockedRequire) => {
  const mod = { exports: {} };
  new Function('module','exports','require',ts.transpileModule(fs.readFileSync(name, 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText)(mod, mod.exports, mockedRequire);
  return mod.exports;
};
(async () => {
  const memory = new Map();
  const storage = {
    documentDirectory: 'private-synthetic/',
    getInfoAsync: async path => ({exists: memory.has(path)}),
    readAsStringAsync: async path => memory.get(path),
    writeAsStringAsync: async (path, text) => memory.set(path,text),
  };
  const fresh = () => load('lib/archive-sheet-visibility.ts', n => { assert.equal(n,'expo-file-system/legacy'); return storage });
  const id = 'ab'.repeat(10), key = 'cloud:' + id;
  const store = fresh();
  await Promise.all([store.setArchiveSheetHidden(' A@example.test ',key,true),store.setArchiveSheetHidden('a@example.test','local:arc_1',true)]);
  assert.deepEqual(await fresh().readArchiveSheetHidden('A@example.test'),[key,'local:arc_1']);
  assert.deepEqual(await store.readArchiveSheetHidden('b@example.test'),[]);
  await store.setArchiveSheetHidden('a@example.test',key,false);
  assert.deepEqual(await fresh().readArchiveSheetHidden('A@example.test'),['local:arc_1']);
  await assert.rejects(store.setArchiveSheetHidden('a@example.test','../../outside',true));
  const requests = [];
  let reply = { archives: [], capabilities: { unlink: 'true' } };
  const api = load('lib/cloud-agent.ts', n => n.endsWith('gateway-client') ? { resilientFetch: async (...args) => {
    requests.push(args); return Response.json(reply);
  } } : {});
  assert.equal((await api.listManagedArchiveCatalog('fixture')).unlinkAvailable,false);
  reply = { archives: [], capabilities: { unlink: true } };
  assert.equal((await api.listManagedArchiveCatalog('fixture')).unlinkAvailable,true);
  const archive = { id, updatedAt: '2026-12-09T00:00:00.000Z', source: 'github-user' };
  reply = {ok:true,disconnected:true,archiveId:id,repositoryDeleted:false};
  await api.unlinkSingleManagedGithubArchive('fixture', archive);
  assert.equal(requests.at(-1)[0],'/v1/archives/' + id + '/unlink');
  assert.deepEqual(JSON.parse(requests.at(-1)[1].body),{confirmation:'unlink',expectedUpdatedAt:archive.updatedAt});
  assert.equal(requests.at(-1)[2].retries,0);
  assert.equal(requests.at(-1)[2].singleAttempt,true);
  reply.repositoryDeleted = true;
  await assert.rejects(api.unlinkSingleManagedGithubArchive('fixture', archive),/not verified/);
  const count = requests.length;
  await assert.rejects(api.unlinkSingleManagedGithubArchive('fixture', {...archive,source:'managed'}));
  assert.equal(requests.length,count);
  const panel = fs.readFileSync('components/github-panel.tsx','utf8');
  assert.match(panel,/Nothing was requested for deletion/);
  assert.match(panel,/Alert\.prompt\('Permanently delete archive\?'/);
  assert.match(panel,/phrase\?\.trim\(\) !== 'DELETE'/);
  assert.match(panel,/if \(archive\.source === 'github-user' \|\| archiveMutationLock\.current\) return;/);
  assert.match(panel,/if \(!catalogScope\?\.unlinkAvailable \|\| archiveMutationLock\.current \|\| archive\.source !== 'github-user'\) return;/);
  const hide = panel.slice(panel.indexOf('  const changeVisibility ='), panel.indexOf('  const offerUnlink ='));
  assert.match(hide,/await setArchiveSheetHidden\(account, key, hiddenValue\)/);
  assert.doesNotMatch(hide,/unlinkSingleManagedGithubArchive|deleteManagedArchive|emitCloudArchivesChanged|refresh\(/);
  assert.match(panel,/Hidden archives/);
  assert.match(panel,/accessibilityLabel="Refresh archives"/);
  assert.match(panel,/onRefresh=\{manualRefreshCatalog\}/);
  assert.match(panel,/accessibilityLabel="Refresh private archive folder"/);
  assert.match(panel,/onRefresh=\{manualRefreshManagedView\}/);
  const subscription = panel.slice(panel.indexOf('const unsubscribe = subscribeCloudArchivesChanged'),panel.indexOf('const loadDir'));
  assert.match(subscription,/subscribeCloudArchivesChanged\(\(\) =>[\s\S]+void refresh\(\)/);
  assert.match(subscription,/unsubscribe\(\);[\s\S]+clearTimeout\(timer\)/);
  assert.doesNotMatch(subscription,/requestId|session\.email|archive\.id/);
  assert.match(panel,/currentSession\?\.token !== session\.token \|\| !isActive\(\)/);
  assert.match(panel,/shownCloud = managedArchives\.filter\(archive => !hidden\.includes/);
  assert.match(panel,/shownLocal = localCandidates\.filter\(archive => !hidden\.includes/);
  const hiddenStart = panel.indexOf('{showHidden ? hiddenRows.map');
  const hidden = panel.slice(hiddenStart, panel.indexOf("if (screen.name === 'managed-browse')", hiddenStart));
  assert.match(hidden,/Browse hidden archive/);
  const openHidden = hidden.slice(hidden.indexOf('Browse hidden archive'), hidden.indexOf('Unhide'));
  assert.match(openHidden,/row\.kind === 'cloud' \? void openManagedArchive\(row\.archive\) : setScreen/);
  assert.equal((openHidden.match(/changeVisibility/g) || []).length,1,'only Unhide changes visibility');
  assert.match(panel,/await writeManagedArchiveFile\([\s\S]+?emitCloudArchivesChanged\(\)/);
  assert.match(panel,/await renameManagedArchiveFile\([\s\S]+?emitCloudArchivesChanged\(\)/);
  assert.match(panel,/Add my archive/);
  console.log('PASS iOS archive visibility: durable per-account hide/unhide, old gateway gating, strict per-link receipt, no destructive fallback');
})().catch(error => { console.error(error); process.exitCode = 1 });
