import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url),ts=require('typescript');
const source=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
function moduleAt(name,stubs={}){
  const code=ts.transpileModule(source(name),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const m={exports:{}};
  new Function('require','module','exports','localStorage',code)(id=>stubs[id],m,m.exports,stubs.localStorage);
  return m.exports;
}
test('retry identity is runtime-only and cannot be shared between account/session/chat/focus changes',()=>{
 const {captureChatRetryScope,canRetryChat}=moduleAt('features/chat/network-retry-scope.ts');
 const one={},two={},captured=captureChatRetryScope(one,'A');
 assert.equal(canRetryChat(captured,captureChatRetryScope(one,'A'),'A',true),true);
 assert.equal(canRetryChat(captured,captureChatRetryScope(two,'A'),'A',true),false);
 assert.equal(canRetryChat(captured,captureChatRetryScope(one,'B'),'B',true),false);
 assert.equal(canRetryChat(captured,captureChatRetryScope(one,'A'),'B',true),false);
 assert.equal(canRetryChat(captured,captureChatRetryScope(one,'A'),'A',false),false);
 assert.equal(canRetryChat(null,captureChatRetryScope(one,'A'),'A',true),false);
 assert.equal(JSON.stringify(captured),'{"sessionIdentity":{},"conversationId":"A"}');
});
test('actual durable store never reposts unowned history and preserves 404 ownership-ambiguous entries',async()=>{
 const legacy={jobId:'',assistantMessageId:'legacy',idempotencyKey:'device-stored',model:'fixture',
   messages:[{role:'user',content:'PRIVATE-LOCAL-FIXTURE'}],pushToken:'legacy-delivery'};
 const old={jobId:'old-account-job',assistantMessageId:'old'};
 const current={jobId:'known-current-job',assistantMessageId:'current'};
 const storage=new Map([['@expert-ai/pending-chat-jobs-v1',JSON.stringify([legacy,old,current])]]);
 const calls=[];
 const repo=moduleAt('lib/chat-job-store.ts',{
  'react-native':{Platform:{OS:'web'}},'expo-file-system/legacy':{},
  localStorage:{getItem:id=>storage.get(id),setItem:(id,value)=>storage.set(id,value)},
  './chat-jobs':{
    createChatJob:()=>{assert.fail('no unowned job create');},
    getChatJob:async(token,id)=>{calls.push(id);if(id===old.jobId)throw Object.assign(Error('unknown owner'),{status:404});return {jobId:id,status:'running',updatedAt:Date.now(),expiresAt:Date.now()+60000};},
    retryChatJob:async()=>assert.fail('healthy delivered job must not retry'),
  },
 });
 const results=await repo.reconcilePendingChatJobs('synthetic-current-session');
 assert.deepEqual(calls,[old.jobId,current.jobId]);
 assert.deepEqual(results.map(r=>r.jobId),[current.jobId]);
 assert.deepEqual(JSON.parse(storage.get('@expert-ai/pending-chat-jobs-v1')),[legacy,old,current]);
});
test('actual Simple Chat retry entry point checks live authority before first dispatch and never regenerates a missing job',()=>{
 const app=source('app/simple-chat.tsx'),start=app.indexOf('  const flushQueuedSend = useCallback');
 const chunk=app.slice(start,app.indexOf('\n  useEffect(',start));
 assert.match(chunk,/if \(!allowed\(q\)\)/);
 assert.ok(chunk.indexOf('if (!allowed(q))')<chunk.indexOf('await runDurableCompletion('));
 assert.ok(chunk.indexOf('if (!allowed(q))')<chunk.indexOf('await runCompletion('));
 assert.equal([...chunk.matchAll(/await runDurableCompletion\(/g)].length,1);
 assert.doesNotMatch(app,/history: retryHistory/);
});

test('uncertain iOS submissions are retained without showing an active check or retry in chat',()=>{
 for (const path of ['features/planner/planner-sheet.tsx','features/scheduled-tasks/components/scheduled-tasks-sheet.tsx']) {
  const component=source(path);
  assert.match(component,/task\.submissionPending \? 'Not confirmed'/);
  assert.match(component,/!task\.submissionPending && task\.scheduledFor/);
 }
 const chat=source('app/simple-chat.tsx');
 assert.match(chat,/text: unconfirmedText, streaming: false, queued: false, failed: false/);
 assert.match(chat,/await forgetChatJobIntent\(assistantId\)/);
});
