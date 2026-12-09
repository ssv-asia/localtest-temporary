import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url),ts=require('typescript');
const src=readFileSync(new URL('../lib/compaction.ts',import.meta.url),'utf8');
const code=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const messages=(n=36,p='User')=>Array.from({length:n},(_,i)=>({role:i%2?'assistant':'user',text:p+' exact item '+i}));
const system={role:'system',content:'Fixture only'};
function setup(provider) {
 const c=[],mod={exports:{}};
 new Function('require','module','exports',code)(name=>{
   assert.equal(name,'./gateway-client');
   return {streamChatCompletion:(input,options,events)=>{
      c.push({input,token:options.token});
      provider?provider(input,options,events,c.length):(events.onDelta('safe-summary-'+c.length),events.onDone());
   }};
 },mod,mod.exports);
 return {...mod.exports,c};
}
test('same exact history reuses summary; continuation summarizes only its added older slice',async()=>{
 const x=setup(),a={token:'fixture-a'},m=messages(36);
 const one=await x.buildHistoryForSend('chat',system,m,a,'chosen');
 const two=await x.buildHistoryForSend('chat',system,m,a,'chosen');
 assert.deepEqual(one,two);assert.equal(x.c.length,1);
 const next=await x.buildHistoryForSend('chat',system,[...m,...messages(2,'New')],a,'chosen');
 assert.equal(x.c.length,2);
 assert.match(x.c[1].input[1].content,/Existing summary.*\n"""/);
 assert.doesNotMatch(x.c[1].input[1].content,/exact item 0\b/);
 assert.equal(next.at(-1).content,'New exact item 1');
 assert.equal(next.length,14);
});
test('same-count edits and truncated branches cannot reuse older archive names or approvals',async()=>{
 const x=setup(),a={token:'fixture-a'},m=messages();
 await x.buildHistoryForSend('chat',system,m,a,'chosen');
 const altered=m.map((item,i)=>i===0?{...item,text:'New archive target'}:item);
 await x.buildHistoryForSend('chat',system,altered,a,'chosen');
 assert.equal(x.c.length,2);assert.match(x.c[1].input[1].content,/New archive target/);
 assert.doesNotMatch(x.c[1].input[1].content,/safe-summary-1/);
 await x.buildHistoryForSend('chat',system,altered.slice(0,33),a,'chosen');
 assert.equal(x.c.length,3);assert.doesNotMatch(x.c[2].input[1].content,/safe-summary-2/);
});
test('session switch with identical conversation ID and text never uses another session summary',async()=>{
 const x=setup(),m=messages(),a={token:'fixture-a'};
 await x.buildHistoryForSend('device-restored-id',system,m,a,'chosen');
 const b={token:'fixture-b'};
 await x.buildHistoryForSend('device-restored-id',system,m,b,'chosen');
 assert.equal(x.c.length,2);assert.doesNotMatch(x.c[1].input[1].content,/safe-summary-1/);
 b.token='rotated';
 await x.buildHistoryForSend('device-restored-id',system,m,b,'chosen');
 assert.equal(x.c.length,3);assert.doesNotMatch(x.c[2].input[1].content,/safe-summary-2/);
});
test('failed partial compaction neither replaces context nor caches a plausible-looking summary',async()=>{
 const x=setup((i,o,e,index)=>{e.onDelta(index===1?'truncated partial':'complete');index===1?e.onError():e.onDone();});
 const a={token:'fixture-a'},m=messages();
 const failed=await x.buildHistoryForSend('chat',system,m,a,'chosen');
 assert.equal(failed.length,m.length+1);assert.equal(failed[1].content,m[0].text);
 const success=await x.buildHistoryForSend('chat',system,m,a,'chosen');
 assert.match(success[1].content,/complete/);assert.doesNotMatch(success[1].content,/truncated partial/);
});
test('automatic held follow-up context builds exact history without preflight network call',async()=>{
 const x=setup(),a={token:'fixture-a'},m=messages();
 const exact=await x.buildHistoryForSend('chat',system,m,a,'chosen',{compact:false});
 assert.equal(x.c.length,0);
 assert.deepEqual(exact.map(item=>item.content),[system.content,...m.map(item=>item.text)]);
});
test('late old-session compaction cannot repopulate the new account cache',async()=>{
 let done;
 const x=setup((i,o,e)=>{if(o.token==='previous'){done=()=>{e.onDelta('previous-account');e.onDone();};}else{e.onDelta('new-account');e.onDone();}});
 const prev={token:'previous'},current={token:'current'},m=messages();
 const old=x.buildHistoryForSend('restored',system,m,prev,'chosen');
 const record=await x.buildHistoryForSend('restored',system,m,current,'chosen');
 done();await old;
 const repeat=await x.buildHistoryForSend('restored',system,m,current,'chosen');
 assert.equal(x.c.length,2);
 assert.equal(repeat[1].content,record[1].content);
 assert.doesNotMatch(repeat[1].content,/previous-account/);
});
