const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const source = name => fs.readFileSync(path.join(__dirname,'..',name), 'utf8');
const out = ts.transpileModule(source('lib/archive-sheet-icons.ts'), { compilerOptions:{ module:ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
let store = '';
const fakeFs = { documentDirectory:'private/', getInfoAsync:async()=>({exists:!!store}),
  readAsStringAsync:async()=>store, writeAsStringAsync:async(_file, contents)=>{store=contents;} };
const mod={exports:{}};
new Function('exports','require',out.outputText)(mod.exports, name=>{
  assert.equal(name,'expo-file-system/legacy'); return fakeFs;
});
const {setArchiveIcon,readArchiveIcons}=mod.exports;
(async()=>{
  const a='cloud:0123456789abcdef0123', b='local:arc_ab1';
  await Promise.all([setArchiveIcon(' FIRST ',a,'leaf-outline'),setArchiveIcon('first',b,'book-outline'),setArchiveIcon('second',a,'bookmark-outline')]);
  assert.deepEqual(await readArchiveIcons('First'),{[a]:'leaf-outline',[b]:'book-outline'});
  assert.deepEqual(await readArchiveIcons('second'),{[a]:'bookmark-outline'});
  await assert.rejects(setArchiveIcon('first',a,'anything'),/valid archive icon/);
  await assert.rejects(setArchiveIcon('first','../../danger','leaf-outline'),/valid archive icon/);
  await setArchiveIcon('first',a,null);
  assert.deepEqual(await readArchiveIcons('first'),{[b]:'book-outline'});
  assert.deepEqual(await readArchiveIcons(''),{});
  const sheet=source('components/github-panel.tsx');
  const open=sheet.slice(sheet.indexOf('const openManagedArchive'),sheet.indexOf('const syncPendingManagedChanges'));
  assert.match(open, /setManagedFiles\(cached\)[\s\S]*?if \(Platform.OS === 'ios'\) \{\s*void listPendingManagedArchiveFiles[\s\S]*?\} else \{\s*const pending = await listPendingManagedArchiveFiles/);
  assert.match(open, /await listManagedArchiveFiles/);
  assert.match(sheet, /subscribeCloudArchivesChanged\(\(\) => \{[\s\S]*?setTimeout\(\(\) => \{ timer = undefined; void refresh\(\); \}, 50\)/);
  const create=sheet.slice(sheet.indexOf('const handleCreateItem'),sheet.indexOf('const handleDeleteManagedFile'));
  assert.match(create,/if \(Platform.OS === 'ios' && screen.archive.source === 'managed'\) \{[\s\S]*?await saveOwnedArchiveExport\(/);
  assert.match(create,/if \(outcome !== 'verified'\) \{[\s\S]*?Refresh this folder before trying again/);
  assert.match(create,/await applyVerifiedManagedWrite[\s\S]*?\} else \{[\s\S]*?await writeManagedArchiveFile/);
  assert.match(sheet, /await getSession\(\)\)\?\.token !== session.token[\s\S]*?active\.archive\.id !== archive\.id/);
  const sync=sheet.slice(sheet.indexOf('const syncPendingManagedChanges'),sheet.indexOf('const loadMoreManagedFiles'));
  assert.match(sync,/synced\.verified[\s\S]*?currentDraft\.content !== file\.content[\s\S]*?await removePendingManagedArchiveFile/);
  console.log('PASS archive polish: owner-scoped icons, cache-first read, verified create, protected explicit draft sync');
})().catch(error=>{console.error(error);process.exitCode=1;});
