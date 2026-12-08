const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const file = 'features/scheduled-tasks/unread-results.ts';
const {outputText, diagnostics} = ts.transpileModule(fs.readFileSync(file,'utf8'), {fileName:file, reportDiagnostics:true, compilerOptions:{module:ts.ModuleKind.CommonJS}});
assert.equal(diagnostics.length,0);
let encryptedStore = null;
let writes = 0;
const mod = {};
vm.runInNewContext(outputText,{ exports:mod, require:() => ({
  getItemAsync:async () => encryptedStore,
  setItemAsync:async (_key, value) => { encryptedStore=value; writes++; }
})});
const {shouldRecordUnreadTaskResult: shouldRecord, updateUnreadTaskResults: update, readUnreadTaskResults: read} = mod;
const result = {persisted:true, status:'completed', text:'Finished study reply', taskConversationId:'target', conversationId:'target', visible:false};
assert.equal(shouldRecord(result),true);
for (const options of [{status:'failed'}, {status:'cancelled'}, {status:'dead_letter'}, {persisted:false}, {error:'Failed'}, {text:''},
  {taskConversationId:undefined}, {taskConversationId:'wrong'}, {visible:true}]) {
  assert.equal(shouldRecord({...result,...options}),false);
}
const hostArray=(xs)=>Array.from(xs);
(async()=>{
  const a='account-a', b='account-b';
  await Promise.all([update(a,'task-a',true), update(a,'task-a',true), update(b,'task-b',true)]);
  assert.equal(writes,2);
  assert.deepEqual(hostArray(await read(a)),['task-a']);
  assert.deepEqual(hostArray(await read(b)),['task-b']);
  await update(a,'task-b',false);
  await update(a,'task-a',false);
  assert.deepEqual(hostArray(await read(a)),[]);
  assert.deepEqual(hostArray(await read(b)),['task-b']);
  assert.doesNotMatch(encryptedStore,/Finished study reply/);
  const chat=fs.readFileSync('app/simple-chat.tsx','utf8');
  assert.match(chat,/accessibilityLabel=\{unreadTaskResultIds\.length \? "Chat history, unread task result"/);
  assert.match(chat,/hasDueScheduledTask && <View style=\{styles.dueDot\}/);
  assert.match(chat,/changeUnreadTaskResult\(taskResultAccount, conversation\.id, false\)/);
  assert.match(chat,/taskResultAccount && !useScheduledTasksStore\.getState\(\)\.loaded/);
  console.log('PASS scheduled result unread: completed and saved only, unopened or background only, separate Calendar dot, account isolation, idempotent mark and exact clear');
})().catch((e)=>{console.error(e);process.exitCode=1;});
