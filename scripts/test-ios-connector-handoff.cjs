const assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript');
const read=p=>fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n');
const load=(p, requireMock = require)=>{
  const mod={};
  new Function('exports','require',ts.transpileModule(read(p),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(mod,requireMock);
  return mod;
};
const c=load('features/agent/connection-contract.ts');
const id='fixture_reference', toolId='fixture_reference_lookup', flowId='ab'.repeat(16), now=10_000, expiry=now+60_000;
const url='https://api.ssv.asia/v1/connections/authorize/'+flowId;
const start={flowId,authorizationUrl:url,expiresAt:expiry,status:'authorization_pending'};
const row={id,label:'Fixture Reference',eligible:true,status:'not_connected'};
const connected={...row,status:'connected'};
const status=(state)=>({id,flowId,expiresAt:expiry,status:state});
const toolMeta={id:toolId,label:'Search fixture reference',readOnly:true,connectionId:id,inputSchema:{
  type:'object',additionalProperties:false,required:['query'],properties:{query:{type:'string',minLength:1,maxLength:120}},
}};
for(const bad of [
  'http://api.ssv.asia/v1/connections/authorize/'+flowId,
  'https://api.ssv.asia.evil.test/v1/connections/authorize/'+flowId,
  'https://user@api.ssv.asia/v1/connections/authorize/'+flowId,
  'https://api.ssv.asia:443/v1/connections/authorize/'+flowId,
  url+'?a=secret',url+'#fragment', url+'/', url.slice(0,-2)+'bb',
]){
  assert.throws(()=>c.checkedBrowserFlow({...start,authorizationUrl:bad},now),/not be verified/);
}
assert.throws(()=>c.checkedBrowserFlow({...start,expiresAt:now-1},now));
assert.throws(()=>c.checkedBrowserFlow({...start,expiresAt:now+3_600_000},now));
assert.throws(()=>c.checkedConnectionStatus({...status('connected'),id:'another_fixture'},id,start));
assert.deepEqual(c.parseConnectionCatalog({connections:[row]}),[row]);
assert.throws(()=>c.parseConnectionCatalog({connections:[row,row]}));
assert.equal(c.isConnectionsCommand('/connections'),true);
assert.equal(c.isConnectionsCommand('Use a Gmail token'),false);
assert.deepEqual(c.parseConnectionTools({tools:[toolMeta]},[row]),[]);
assert.deepEqual(c.parseConnectionTools({tools:[{...toolMeta,readOnly:false}]},[connected]),[]);
assert.deepEqual(c.parseConnectionTools({tools:[{...toolMeta,inputSchema:{...toolMeta.inputSchema,properties:{query:{type:'string',minLength:1,maxLength:999}}}}]},[connected]),[]);
const tool=c.parseConnectionTools({tools:[toolMeta]},[connected])[0];
assert.equal(tool.id,toolId);
assert.throws(()=>c.checkedConnectionToolReceipt({toolId,result:{text:'fixture'},firstPartyOnly:false},tool));

let gets=[], posts=[], currentRow=connected;
const api=load('features/agent/connections-client.ts', id=>{
  if(id==='./connection-contract') return c;
  if(id==='@/lib/gateway-client') return {resilientFetch:async (path,req,options)=>{
    assert.equal(options.singleAttempt,true);assert.equal(options.retries,0);
    assert.equal(req.headers.Authorization,'Bearer valid-fixture');
    if(req.method==='POST') posts.push({path,payload:JSON.parse(req.body)}); else gets.push(path);
    if(path.endsWith('/catalog')) return Response.json({connections:[currentRow]});
    if(path.endsWith('/tools')) return Response.json({tools:[toolMeta]});
    if(path.endsWith('/invoke')) return Response.json({toolId,result:{text:'verified synthetic result'},firstPartyOnly:true});
    if(path.endsWith('/revoke')) {currentRow={...connected,status:'disabled'};return Response.json({id:row.id,status:'disabled'});}
    throw Error('Unexpected route '+path);
  }};
  throw Error(id);
});
async function test() {
  let valid=true,nextState='authorization_pending',opens=[],starts=0;
  const flow=c.createConnectionHandoff({isCurrent:async()=>valid,now:()=>now,
    start:async()=>{starts++;return start},open:async next=>{opens.push(next);return {type:'success',url:'expert-ai://claim-connected'}},
    status:async()=>status(nextState)
  });
  assert.equal(await flow.connect(row),'authorization_pending','browser result was never trusted');
  assert.deepEqual(opens,[url]);assert.equal(flow.canRefresh(),true);
  await assert.rejects(flow.connect(row));assert.equal(starts,1);
  nextState='cancelled';
  assert.equal(await flow.refresh(),'cancelled');assert.equal(await flow.refresh(),null);
  await assert.rejects(flow.connect(row),/Reopen Connections/,'replayed signed flow must not re-open');
  assert.deepEqual(opens,[url]);
  let opened=false;
  const stale=c.createConnectionHandoff({isCurrent:async()=>valid,now:()=>now,
    start:async()=>{valid=false;return start;},open:async()=>{opened=true;},status:async()=>status('connected')
  });
  await assert.rejects(stale.connect(row),/chat where/);assert.equal(opened,false);
  valid=true;
  let finish;
  const cancelled=c.createConnectionHandoff({isCurrent:async()=>valid,now:()=>now,
    start:async()=>start,open:async()=>({type:'cancel'}),status:()=>new Promise(resolve=>{finish=resolve;})
  });
  const awaiting = cancelled.connect(row);
  while(!finish) await new Promise(resolve=>setImmediate(resolve));
  cancelled.clear();
  finish(status('connected'));
  await assert.rejects(awaiting,/chat where/,'closed sheet must not accept stale proof');
  assert.equal(await api.invokeConnectionTool('valid-fixture',tool,' keyword ',async()=>true),'verified synthetic result');
  assert.deepEqual(posts.at(-1),{path:'/v1/connections/tools/'+toolId+'/invoke',payload:{arguments:{query:'keyword'},confirm:true}});
  await api.revokeConnection('valid-fixture',id,async()=>true);
  assert.deepEqual(posts.at(-1),{path:'/v1/connections/'+id+'/revoke',payload:{confirm:true}});
  const n=posts.length;
  await assert.rejects(api.invokeConnectionTool('valid-fixture',tool,'keyword',async()=>true),/no longer available/);
  assert.equal(posts.length,n,'stale invocation refused after revocation');
  const sheet=read('features/agent/connections-sheet.tsx');
  assert.doesNotMatch(sheet,/sendText\(|streamChatCompletion|AsyncStorage|recordSession/);
  assert.match(sheet,/void connect\(row\)/);
  assert.match(sheet,/Run this read-only search/);
  const agent=read('features/agent/components/agent-chat-gateway-runtime.tsx');
  const simple=read('app/simple-chat.tsx');
  assert.match(agent,/isConnectionsCommand\(text\)[\s\S]*?draft\.setText\(agentDraftKey,text\)[\s\S]*?setConnectionScope\([\s\S]*?return;/);
  assert.match(simple,/isConnectionsCommand\(raw\)[\s\S]*?setConnectionScope\([\s\S]*?return;/);
  console.log('PASS generic connection handoff: exact first-party URL, signed status only, stale/cancelled/replayed return, same-build reviewed read-only tool, and revocation.');
}
test().catch(e=>{console.error(e);process.exitCode=1});
