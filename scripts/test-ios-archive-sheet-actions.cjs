const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const ts = require('typescript');
const panel = fs.readFileSync('components/github-panel.tsx','utf8').replace(/\r\n/g,'\n');
const home = panel.slice(panel.indexOf('// --- Archives list (home)'), panel.indexOf("if (screen.name === 'managed-browse')",panel.indexOf('// --- Archives list (home)')));
const ordered = ['Add my archive','Join by link','>Disconnect GitHub<','>Cloud Archives<','>Local Archives<','Hidden archives','Suggested'];
let last=-1;
for (const item of ordered) {
  const at=home.indexOf(item);
  assert.ok(at > last, item + ' appears in the archive-sheet order');
  last=at;
}
assert.ok(!home.includes('An Archive is a library of notes'));
assert.ok(home.includes('<ArchiveInfo title="Cloud Archives"'));
assert.ok(home.includes('<ArchiveInfo title="Local Archives"'));
const help=panel.slice(panel.indexOf('function ArchiveInfo'),panel.indexOf('function isEditableFile'));
const transpile=source=>ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
const alerts=[];
const Alert={alert:(...args)=>alerts.push(args)};
const React={createElement:(kind,props)=>({kind,props})};
const info=new Function('React','Pressable','Ionicons','Alert',transpile(help)+'\nreturn ArchiveInfo;')(React,'button','info',Alert);
const control=info({title:'Cloud Archives',details:'No repository deletion.',color:'blue'});
assert.equal(control.props.accessibilityLabel,'About Cloud Archives');
control.props.onPress();
assert.equal(alerts[0][0],'Cloud Archives');
assert.deepEqual(alerts[0][2],[{text:'Done',style:'cancel'}]);
assert.equal(alerts[0][3].cancelable,true);
const rows=home.slice(home.indexOf('{showHidden ? hiddenRows.map'),home.indexOf('{unjoinedSuggested.length'));
assert.ok(rows.includes("Platform.OS === 'ios' && row.kind === 'cloud' && row.archive.source === 'github-user' && catalogScope?.unlinkAvailable"));
assert.ok(rows.includes('onPress={() => offerUnlink(row.archive)}'));
assert.ok(rows.includes('onPress={() => handleRemoveArchive(row.archive)}'));
assert.ok(!/deleteManagedArchive|confirmDeleteManagedArchive/.test(rows));
assert.match(home,/pathname: '\/agent-chat', params: \{ runtime: 'cloud', archiveId: archive\.id, returnTo: 'archive' \}/);

const exact=panel.slice(panel.indexOf('  const offerUnlink ='),panel.indexOf('  const confirmDeleteManagedArchive'));
const linked={id:'linked',source:'github-user',name:'Linked notes',repoFullName:'owner/notes'};
const managed={id:'managed',source:'expert-ai',name:'Managed notes'};
const scope={unlinkAvailable:true,token:'original-signed',account:'owner@example.test'};
const lock={current:false}, calls=[], revision={current:3};
let session={email:scope.account,token:scope.token};
let catalog=[linked,managed];
const names=['catalogScope','archiveMutationLock','Alert','getSession','unlinkSingleManagedGithubArchive',
  'managedCatalogRequestRef','writeManagedArchiveCache','managedArchives','setManagedArchives','refresh','emitCloudArchivesChanged'];
const deps=[scope,lock,Alert,async()=>session, async(token,archive)=>calls.push([token,archive.id]),
  revision,(_email,items)=>calls.push(items.map(row=>row.id)),catalog,fn=>{catalog=fn(catalog)},
  ()=>calls.push('refreshed'),()=>calls.push('changed')];
const unlink=new Function(...names,transpile(exact)+'\nreturn offerUnlink;')(...deps);
(async()=>{
 const count=alerts.length;
 unlink(managed);
 assert.equal(alerts.length,count,'owned managed archive cannot take the GitHub unlink path');
 unlink(linked);
 const confirmation=alerts.at(-1);
 assert.equal(confirmation[0],'Unlink this GitHub archive?');
 assert.match(confirmation[1],/does not delete anything on GitHub/);
 assert.equal(calls.length,0,'no request without explicit confirmation');
 session={email:scope.account,token:'changed-session'};
 confirmation[2].find(button=>button.text==='Unlink only').onPress();
 await new Promise(r=>setImmediate(r));
 assert.equal(calls.length,0,'account-session change invalidates confirmation');
 assert.equal(lock.current,false);
 session={email:scope.account,token:scope.token};
 unlink(linked);
 alerts.at(-1)[2].find(button=>button.text==='Unlink only').onPress();
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls,[[scope.token,linked.id],[managed.id],'refreshed','changed']);
 assert.deepEqual(catalog,[managed]);
 console.log('PASS archive sheet: actions above lists, accessible dismissible help, exact Agent archive, confirmed non-destructive hidden unlink');
})().catch(error=>{console.error(error);process.exitCode=1;});
