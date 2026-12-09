// Exercises actual chat-history persistence with a cold module reload.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const {outputText} = ts.transpileModule(read('lib/chat-history.ts'), {compilerOptions:{module:ts.ModuleKind.CommonJS}});
const hasOwn=(row,key)=>Object.prototype.hasOwnProperty.call(row,key);
const source=read('app/simple-chat.tsx');
const ui=source.slice(source.indexOf('const handleBranchConversation'),source.indexOf('const handleDeleteConversation'));
assert.match(ui,/saveConversation\(branch\.id, branch\.messages, branch\.modelId, \{ title: branch\.title, projectId: branch\.projectId \}\)/);
assert.match(ui,/saved\.title !== branch\.title \|\| saved\.projectId !== branch\.projectId/);
assert.match(ui,/handleOpenConversation\(saved\)/);
assert.match(ui,/Alert\.alert\('Branch not verified'/);
assert.doesNotMatch(ui,/saveDocument|writeManagedArchiveFile/);

function fakeDisk(platform){
  const primary='memory/chat_conversations_v1.json';
  const files=new Map();
  const local=new Map();
  let failWrite=false;
  function assertWrite(){if(failWrite)throw Error('Synthetic write failure');}
  const fileSystem={
    documentDirectory:'memory/',
    async getInfoAsync(p){return {exists:files.has(p)};},
    async readAsStringAsync(p){if(!files.has(p)) throw Error('Missing '+p);return files.get(p);},
    async writeAsStringAsync(p,text){assertWrite();files.set(p,text);},
    async deleteAsync(p){files.delete(p);},
    async copyAsync({from,to}){assertWrite();files.set(to,files.get(from));},
    async moveAsync({from,to}){assertWrite();files.set(to,files.get(from));files.delete(from);},
  };
  const localStorage={
    getItem:key=>local.get(key)??null,
    setItem:(key,value)=>{assertWrite();local.set(key,value);},
    removeItem:key=>local.delete(key),
  };
  return {
    setFailure(v){failWrite=v;},
    entries(){return JSON.parse(platform==='web' ? local.get('chat_conversations_v1') : files.get(primary));},
    reload(){
      const exports={};vm.runInNewContext(outputText,{exports,localStorage,require(id){
        if(id==='react-native')return {Platform:{OS:platform}};
        if(id==='expo-file-system/legacy')return fileSystem;
        throw Error('Unexpected dependency '+id);
      }});
      return exports;
    }
  };
}
(async()=>{
 for(const platform of ['android','ios','web']) {
  const disk=fakeDisk(platform);
  let store=disk.reload();
  const parent=[{id:'p1',role:'user',text:'Original question'},{id:'p2',role:'assistant',text:'Original answer',servedModel:'serving-model'}];
  await store.saveConversation('parent',parent,'expert-ai');
  await store.assignConversationToProject('parent','project-a');
  await store.togglePinConversation('parent');
  const branch=parent.map((m,i)=>({...m,id:'b'+i}));
  await store.saveConversation('branch',branch,'expert-ai',{title:'Branch \u00b7 Original question',projectId:'project-a'});
  const backing=disk.entries().find(c=>c.id==='branch');
  assert.equal(backing.title,'Branch \u00b7 Original question',platform);
  assert.equal(backing.projectId,'project-a');
  assert.equal(hasOwn(backing,'pinned'),false);
  assert.deepEqual(backing.messages,branch);
  store=disk.reload();
  const restored=(await store.listConversations()).find(c=>c.id==='branch');
  assert.equal(restored.title,'Branch \u00b7 Original question');
  await store.saveConversation('branch',[...branch,{id:'b3',role:'user',text:'Branch follow-up'}],'expert-ai');
  await store.assignConversationToProject('branch',null);
  await store.saveConversation('branch',branch,'expert-ai');
  const old=(await disk.reload().listConversations()).find(c=>c.id==='parent');
  const later=(await disk.reload().listConversations()).find(c=>c.id==='branch');
  assert.deepEqual(JSON.parse(JSON.stringify(old.messages)),parent);
  assert.equal(old.title,'Original question'); assert.equal(old.pinned,true); assert.equal(old.projectId,'project-a');
  assert.equal(later.title,'Branch \u00b7 Original question'); assert.equal(later.projectId,undefined); assert.equal(later.messages.length,3);
  disk.setFailure(true);
  await assert.rejects(()=>store.saveConversation('not-verified',branch,'expert-ai',{title:'Not verified'}),/Synthetic write failure/);
  disk.setFailure(false);
  assert.equal((await disk.reload().listConversations()).some(c=>c.id==='not-verified'),false);
 }
 console.log('Branch persisted independently on iOS/Android/web mock storage; verified title/project after cold reload, follow-up, project move and failed write.');
})().catch(error=>{console.error(error);process.exitCode=1;});
