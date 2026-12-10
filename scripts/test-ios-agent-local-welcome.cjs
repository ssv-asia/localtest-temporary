const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const read=p=>fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n');
const modulePath='features/agent/ios-agent-local-welcome.ts';
const storage=new Map();
let writes=0, failure=false;
const secure={getItemAsync:async k=>{if(failure)throw Error('storage offline');return storage.get(k)??null;},
  setItemAsync:async(k,v)=>{writes++;storage.set(k,v)}};
function load(){
 const mod={};
 const compiled=ts.transpileModule(read(modulePath),{fileName:modulePath,reportDiagnostics:true,
   compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}});
 assert.deepEqual(compiled.diagnostics,[]);
 new Function('exports','require',compiled.outputText)(mod,n=>{
   assert.equal(n,'expo-secure-store','a local onboarding card can never import any Gateway/model client');return secure;
 });
 return mod;
}
async function main(){
 const a=load();
 const empty={id:'draft-test',title:'New chat',messages:[]};
 assert.equal(a.isFirstIosAgentLocalWelcomeEligible([],false),true);
 assert.equal(a.isFirstIosAgentLocalWelcomeEligible([empty],false),true,'an unused old-install placeholder is eligible');
 for(const existing of [[{...empty,title:'Existing custom chat'}],[{...empty,messages:['first user turn']}],[{...empty,archiveId:'b'.repeat(20)}],
  [{...empty,proactiveAt:1700000}],[empty,{...empty,id:'another'}]])assert.equal(a.isFirstIosAgentLocalWelcomeEligible(existing,false),false);
 assert.equal(a.isFirstIosAgentLocalWelcomeEligible([],true),false,'archive, widget or notification entry takes priority');
 const noDraft={getText:()=>'',getAttachments:()=>[]};
 assert.equal(a.hasIosAgentEntryDraft(noDraft,'a@example.test','draft-test'),false);
 for(const key of ['ios-agent:a@example.test:draft-test','ios-agent:a@example.test:new','draft-test','cloud-agent-new']){
   assert.equal(a.hasIosAgentEntryDraft({...noDraft,getText:k=>key===k?'private draft':''},'a@example.test','draft-test'),true);
   assert.equal(a.hasIosAgentEntryDraft({...noDraft,getAttachments:k=>key===k?[{}]:[]},'a@example.test','draft-test'),true);
 }
 assert.equal(a.hasIosAgentEntryDraft({...noDraft,getText:k=>k==='ios-agent:b@example.test:new'?'other account':''},'a@example.test','draft-test'),false);
 const current=async()=>true;
 assert.deepEqual(await Promise.all([a.reserveFirstIosAgentLocalWelcome('A@example.test',current),a.reserveFirstIosAgentLocalWelcome('a@example.test',current)]),[true,false]);
 assert.equal(writes,1);
 assert.equal(await load().reserveFirstIosAgentLocalWelcome('a@example.test',current),false,'persisted after a restart');
 let reads=0;
 assert.equal(await a.reserveFirstIosAgentLocalWelcome('b@example.test',async()=>++reads===1),false,'screen changed while storage was being checked');
 assert.equal(await a.reserveFirstIosAgentLocalWelcome('b@example.test',current),true,'same device, independent account');
 failure=true;
 assert.equal(await a.reserveFirstIosAgentLocalWelcome('c@example.test',current),false);
 assert.equal(writes,2);
 assert.match(a.IOS_AGENT_LOCAL_WELCOME_TEXT,/What would you like to organize first/);
 assert.equal(a.isIosAgentLocalWelcome({id:a.iosAgentLocalWelcomeId('id'),localOnly:true}),true);
 assert.equal(a.isIosAgentLocalWelcome({id:a.iosAgentLocalWelcomeId('id')}),false);
 const path='features/agent/components/agent-chat-gateway-runtime.tsx';
 const s=read(path);
 const tsx=ts.transpileModule(s,{fileName:path,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}});
 assert.deepEqual(tsx.diagnostics,[]);
 const local=s.slice(s.indexOf('// First open needs no Gateway model'),s.indexOf("if (Platform.OS !== 'ios' || !ready || archiveCapabilitiesLoading"));
 assert.match(local,/hasIosAgentEntryDraft[\s\S]*?reserveFirstIosAgentLocalWelcome[\s\S]*?localOnly:true[\s\S]*?await persist/);
 assert.doesNotMatch(local,/runJob\(|startCloudAgentJob|requireVerifiedIosAgentConsent|listManagedArchiveCatalog|fetch\(|getOrCreateTodayNote/);
 assert.match(s,/if \(message\.localOnly\) return \[\]/);
 assert.match(s,/canCreateOwnedArchive&&!archives.length\?'Create a private archive':'Open Archives'/);
 assert.match(s,/archiveCreateCapability\?\.token===token/);
 console.log('PASS iOS Agent first-open local welcome: once per account, no AI/network, respects drafts/navigation and gates explicit archive creation.');
}
main().catch(err=>{console.error(err);process.exitCode=1});
