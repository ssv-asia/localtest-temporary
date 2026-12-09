const assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript');
const read = path => fs.readFileSync(path,'utf8').replace(/\r\n/g,'\n');
const load = (p, requireMock = require) => {
  const mod = {};
  new Function('exports','require',ts.transpileModule(read(p), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(mod,requireMock);
  return mod;
};
const disk = new Map(), root = 'memory:///';
let writes=0, interrupt=false;
const fixture = {
  documentDirectory:root, getInfoAsync:async p=>({exists:disk.has(p)}),
  readAsStringAsync:async p=>{if(!disk.has(p)) throw Error('missing'); return disk.get(p)},
  writeAsStringAsync:async(p,s)=>disk.set(p,s), deleteAsync:async p=>disk.delete(p),
  copyAsync:async({from,to})=>disk.set(to,disk.get(from)),
  moveAsync:async({from,to})=>{writes++; if(!interrupt) disk.set(to,disk.get(from)); disk.delete(from)},
};
const requireNative = n=>{
  if(n==='react-native') return {Platform:{OS:'ios'}};
  if(n==='expo-file-system/legacy') return fixture;
  throw Error('Unexpected dependency '+n);
};
const names=['chat-history','daily-notes','projects-store','documents-store'];
const deps=Object.fromEntries(names.map(n=>['@/lib/'+n,load('lib/'+n+'.ts',requireNative)]));
const store=load('features/agent/local-knowledge-store.ts',n=>{
  if(!deps[n])throw Error('Unexpected network/backup/store dependency '+n);
  return deps[n];
}).localKnowledgeStore;
const core=load('features/agent/local-knowledge-runtime.ts');
const paths=Object.fromEntries(Object.entries({chat:'chat_conversations_v1',note:'daily_notes_v1',project:'expert_ai_projects_v1',doc:'expert_ai_documents_v1'}).map(([k,v])=>[k,root+v+'.json']));
const readDisk=k=>JSON.parse(disk.get(paths[k])??'[]'); const seed=(k,rows)=>disk.set(paths[k],JSON.stringify(rows));
const chat={id:'c_fixture_chat',title:'Fixture chat',messages:[{role:'user',text:'Private local transcript'}],modelId:'x',updatedAt:1};
const project={id:'proj_123456',name:'My project',updatedAt:1,createdAt:1};
const doc={id:'doc_123456',title:'Draft',kind:'markdown',content:'old',updatedAt:1,createdAt:1,conversationId:chat.id};
const pdf={...doc,id:'doc_pdf123',kind:'pdf'};
const note={id:'2026-12-09',title:'Note',body:'old',updatedAt:1,createdAt:1,touched:true};
seed('chat',[chat]);seed('project',[project]);seed('doc',[doc,pdf]);seed('note',[note]);
async function test() {
  let current=true,now=0;
  const scope={token:'test',conversationId:'c_open_chat',protectedConversationId:'c_open_chat'};
  const api=core.createLocalKnowledgeRuntime(store,scope,async()=>current,()=>now);
  assert.equal(core.isLocalKnowledgeCommand('/knowledge'),true);assert.equal(core.isLocalKnowledgeCommand('Upload my knowledge'),false);
  assert.equal((await api.list('chat','fixture')).matches[0].text,undefined);
  assert.match((await api.open('chat',chat.id)).text,/Private local transcript/);
  await assert.rejects(api.open('document','../private.md'));
  await assert.rejects(api.preview({operation:'edit',kind:'document',id:pdf.id,title:'X',text:'text'}),/existing Documents viewer/);
  const move=await api.preview({operation:'organize',kind:'chat',id:chat.id,projectId:project.id});
  assert.equal(writes,0);
  assert.equal(await api.confirm(move),'verified'); assert.equal((await api.listProjectChats(project.id)).total,1);
  await assert.rejects(api.confirm(move),/fresh preview/);
  const variants=[
    {operation:'organize',kind:'chat',id:chat.id,projectId:null},
    {operation:'edit',kind:'note',id:note.id,text:' precise \n\n'},
    {operation:'edit',kind:'document',id:doc.id,title:'New draft',text:' precise \n\n'},
    {operation:'edit',kind:'project',id:project.id,title:'Renamed'},
    {operation:'create',kind:'project',title:'Extra project'},
    {operation:'create',kind:'document',title:'Extra doc',text:'created text'},
  ];
  for(const action of variants) assert.equal(await api.confirm(await api.preview(action)),'verified');
  assert.deepEqual(readDisk('chat')[0].messages,chat.messages); assert.equal(readDisk('chat')[0].projectId,undefined);
  assert.equal(readDisk('note')[0].body,' precise \n\n');
  assert.equal(readDisk('doc').find(row=>row.id===doc.id).content,' precise \n\n');
  assert.deepEqual(readDisk('doc').find(row=>row.id===pdf.id),pdf);
  const stale=await api.preview({operation:'edit',kind:'document',id:doc.id,title:'Stale',text:'No'});
  seed('doc',readDisk('doc').map(row=>row.id===doc.id?{...row,content:'changed elsewhere'}:row));
  const prior=writes;
  assert.equal(await api.confirm(stale),'conflict');assert.equal(writes,prior);
  const exp=await api.preview(variants.at(-1));now=300001;await assert.rejects(api.confirm(exp),/fresh preview/);
  const denied=await api.preview(variants.at(-1));current=false;await assert.rejects(api.confirm(denied),/current session/);
  assert.equal(writes,prior);current=true;
  interrupt=true;
  const pending=await api.preview(variants.at(-1));
  assert.equal(await api.confirm(pending),'unverified');assert.equal(writes,prior+1);
  await assert.rejects(api.confirm(pending),/fresh preview/);
  const sheet=read('features/agent/local-knowledge-sheet.tsx');
  assert.match(sheet,/Review items on this device[\s\S]+Confirm this change/);
  assert.doesNotMatch(sheet,/resilientFetch|streamChatCompletion|saveDailyArchiveBackup/);
  assert.match(read('app/simple-chat.tsx'),/isLocalKnowledgeCommand\(raw\)[\s\S]*?setLocalKnowledge[\s\S]*?return;/);
  assert.match(read('features/agent/components/agent-chat-gateway-runtime.tsx'),/isLocalKnowledgeCommand\(text\)[\s\S]*?setLocalKnowledge[\s\S]*?return;/);
  console.log('PASS local Knowledge: selected-only previews, exact canonical readback, reversible chat organization, stale/expired/uncertain guards, no network.');
}
test().catch(err=>{console.error(err);process.exitCode=1});
