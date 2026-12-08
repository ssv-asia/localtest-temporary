const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const read=p=>fs.readFileSync(p,'utf8');
function load(path, imports={}) {
  const exports={};
  vm.runInNewContext(ts.transpileModule(read(path), {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,
    {exports, require: m=>{assert.ok(Object.hasOwn(imports,m),m);return imports[m];}, URL});
  return exports;
}
const storage=new Map();
const snapshots=(platform='ios')=>load('features/agent/ios-cloud-check-in.ts',{
  'react-native':{Platform:{OS:platform}},
  'expo-secure-store':{getItemAsync:async k=>storage.get(k)??null,setItemAsync:async(k,v)=>storage.set(k,v)},
});
(async()=>{
  const now=1_800_000_000_000, day=86_400_000;
  const a=snapshots();
  const entry={firstVisit:true,emptyConversation:true,anyPending:false,hasDraft:false,openedFromWidgetOrResult:false,hasArchiveTools:true};
  assert.equal(a.planIosCloudEntry(entry,now),'welcome');
  assert.equal(a.planIosCloudEntry({...entry, hasArchiveTools:false},now),'welcome');
  assert.equal(a.planIosCloudEntry({...entry, hasDraft:true},now),null);
  assert.equal(a.planIosCloudEntry({...entry, anyPending:true},now),null);
  assert.equal(a.planIosCloudEntry({...entry, openedFromWidgetOrResult:true},now),null);
  assert.equal(a.planIosCloudEntry({...entry, firstVisit:false, previousCheckInAt:now-day},now),null);
  assert.equal(a.planIosCloudEntry({...entry, firstVisit:false, previousCheckInAt:now-day-1},now),'summary');
  assert.equal(a.planIosCloudEntry({...entry, firstVisit:false, hasArchiveTools:false},now),null);
  assert.equal(await a.reserveIosCloudCheckIn('a@example.com',now),false,'default off');
  await a.saveIosCloudCheckIn('a@example.com',true);
  assert.equal(await a.iosCloudCheckInEnabled('A@example.com'),true);
  assert.equal(await a.iosCloudCheckInEnabled('b@example.com'),false,'account isolated');
  assert.deepEqual(await Promise.all([a.reserveIosCloudCheckIn('a@example.com',now),a.reserveIosCloudCheckIn('a@example.com',now)]),[true,false]);
  assert.equal(await snapshots().reserveIosCloudCheckIn('a@example.com',now+day),false,'restored no second job even after process restart');
  assert.equal(await snapshots().reserveIosCloudCheckIn('a@example.com',now+day+1),true);
  await a.saveIosCloudCheckIn('a@example.com',false);
  assert.equal(await a.reserveIosCloudCheckIn('a@example.com',now+3*day),false,'decline/disable persists');
  assert.equal(await snapshots('android').reserveIosCloudCheckIn('a@example.com',now),false);
  const decoders=load('features/auth/ios-review-contract-proposal.ts');
  const {createStagedIosReviewClient}=load('features/auth/ios-review-transport-staged.ts',{'./ios-review-contract-proposal':decoders});
  let config={supportsFullIosAiConsent:true,aiConsentVersion:'v2'}; const called=[];
  const gateway=createStagedIosReviewClient('https://test.invalid',async url=>{
    called.push(url);
    return {status:200,json:async()=>url.endsWith('/capabilities')?config:{policyVersion:'v2',accepted:true,categories:['Archive file lists'],recipients:[{name:'Named fixture',purpose:'Read-only check-in'}],policyUrl:'https://ssv.asia/privacy-policy/'}};
  });
  await assert.rejects(gateway.readConsent('test-token',undefined,false,true),{code:'unsupported'});
  const receipt=await gateway.readConsent('test-token');assert.equal(receipt.cloudArchiveCheckIn,false);
  config={...config,supportsIosCloudArchiveCheckIn:true};
  assert.equal((await gateway.readConsent('test-token',undefined,false,true)).cloudArchiveCheckIn,true);
  const runtime=read('features/agent/components/agent-chat-gateway-runtime.tsx');
  assert.match(runtime,/await requireVerifiedIosAgentConsent\(false, true\)[\s\S]+await reserveIosCloudCheckIn[\s\S]+await runJob\(next, \[\], assistant.id, instruction, \{ token, tools: readTools, iosArchiveCheckIn: true/);
  assert.match(runtime,/tool\.function\.name === 'archive_list' \|\| tool\.function\.name === 'archive_list_files'/);
  assert.match(runtime,/widgetOpen === '1' \|\| notificationConversationId \|\| notificationJobId/);
  assert.match(runtime,/getChatJob\(token, entry.jobId\)/);
  assert.match(read('lib/cloud-agent.ts'),/input.iosArchiveCheckIn \? \{ iosCloudArchiveCheckIn: true \}/);
  assert.match(read('features/auth/ios-ai-consent-modal.tsx'),/It runs an AI turn and can count toward plan usage\./);
  console.log('PASS iOS Cloud welcome/24h check-ins: declined/default off, dedicated verified capability, durable dedupe, restricted metadata, preserved plans, and pending reconnect without a new job.');
})().catch(error=>{console.error(error);process.exitCode=1;});
