const assert=require('node:assert/strict'), fs=require('node:fs'), ts=require('typescript');
const read=p=>fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n');
const compile=(p,jsx=false)=>ts.transpileModule(read(p),{reportDiagnostics:true,fileName:p,compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020, ...(jsx?{jsx:ts.JsxEmit.ReactJSX}:{})}});
for(const p of ['features/agent/archive-export-picker.tsx','features/agent/local-knowledge-sheet.tsx','features/agent/local-note-review-sheet.tsx'])
  assert.deepEqual(compile(p,true).diagnostics,[],p);
const id='a'.repeat(20), other='b'.repeat(20), archive={id,name:'Private managed archive'}, destination='folder space/note.md';
let seen=[], writes=0, receipt, reply=201, current=true, validSource=true,
  supported=true, readback={content:'text ❤️',truncated:false};
const rows=[{...archive,source:'managed',visibility:'private'},{id:other,name:'Private linked archive',visibility:'private',source:'github-user'},
  {id:'c'.repeat(20),name:'Public',visibility:'public',source:'managed'},{id:'../fake',name:'Invalid',visibility:'private',source:'managed'}];
const fixtures={
  '@/lib/cloud-agent':{
    listManagedArchiveFiles:async(token,who,offset,limit,folder)=>{
      seen.push({token,who,offset,limit,folder});
      return {files:['folder space/A','folder space/A','folder space/A/nested','folder space/../escape','unrelated','folder space/open.md']
        .map(path=>({path,entryType:path.endsWith('.md')?'file':'directory'})),nextOffset:50};
    },
    readManagedArchiveFile:async(token,id,path)=>{seen.push({read:true,token,id,path});return readback;},
  },
  '@/lib/gateway-client':{resilientFetch:async(url,params,opts)=>{
    seen.push({url,params,opts});
    if(url==='/v1/archives')return Response.json({archives:rows,...(supported?{capabilities:{ownedArchiveExport:true}}:{})});
    ++writes;
    if(reply==='lost') throw Error('simulated lost response');
    return Response.json(receipt,{status:reply});
  }},
};
const a={}; const compiled=compile('features/agent/archive-export.ts');assert.deepEqual(compiled.diagnostics,[]);
new Function('exports','require',compiled.outputText)(a,n=>{assert.ok(fixtures[n],n); return fixtures[n];});
const request={token:'signed-test',archive,path:destination,supported:true,isCurrent:async()=>current,
  draft:{title:'Private note',filename:'note.md',markdown:'text ❤️',verifySource:async()=>validSource}};
async function main(){
  receipt={ok:true,verified:true,createOnly:true,path:destination};
  assert.deepEqual(await a.listOwnedArchiveExportDestinations('signed-test'),{supported:true,archives:[archive]});
  supported=false;
  assert.equal((await a.listOwnedArchiveExportDestinations('signed-test')).supported,false);
  assert.deepEqual(await a.listArchiveExportFolders('signed-test',archive,'folder space'),{folders:['folder space/A'],nextOffset:50});
  assert.deepEqual(await a.listArchiveExportFolders('signed-test',archive,'folder space',50),{folders:['folder space/A'],nextOffset:null});
  await assert.rejects(a.listArchiveExportFolders('signed-test',archive,'../private'),/valid private archive/);
  assert.equal(a.archiveExportSize('日'.repeat(8_000)),24000);
  assert.equal(a.archiveExportSize('日'.repeat(8_001)),Infinity);
  assert.equal(a.archiveExportSize('\uD801'),Infinity);
  for(const path of ['../folder/note.md','./note.md','a/%2e%2e/note.md','a//note.md','a/note.txt','a/https:what.md','a\\b/note.md']){
    assert.equal(await a.saveOwnedArchiveExport({...request,path}),'denied');
    assert.equal(writes,0);
  }
  assert.equal(await a.saveOwnedArchiveExport({...request,supported:false}),'unsupported');
  assert.equal(await a.saveOwnedArchiveExport({...request,draft:{...request.draft,markdown:'X'.repeat(24_001)}}),'denied');
  current=false; assert.equal(await a.saveOwnedArchiveExport(request),'cancelled'); current=true;
  validSource=false; assert.equal(await a.saveOwnedArchiveExport(request),'cancelled'); validSource=true;
  const op=new AbortController();op.abort();assert.equal(await a.saveOwnedArchiveExport({...request,signal:op.signal}),'cancelled');
  assert.equal(writes,0);
  assert.equal(await a.saveOwnedArchiveExport(request),'verified');
  assert.equal(writes,1);
  const dispatch=seen.at(-2);
  assert.equal(dispatch.url,'/v1/archives/'+id+'/file?path=folder+space%2Fnote.md');
  assert.deepEqual(JSON.parse(dispatch.params.body),{content:request.draft.markdown,createOnly:true});
  assert.equal(dispatch.params.method,'POST');assert.equal(dispatch.opts.singleAttempt,true);assert.equal(dispatch.opts.retries,0);
  assert.deepEqual(seen.at(-1),{read:true,token:'signed-test',id,path:destination});
  reply=409;assert.equal(await a.saveOwnedArchiveExport(request),'conflict');
  reply=201; receipt={...receipt,path:'different.md'};assert.equal(await a.saveOwnedArchiveExport(request),'unverified');
  receipt={...receipt,path:destination};readback={content:'different',truncated:false};assert.equal(await a.saveOwnedArchiveExport(request),'unverified');
  readback={content:request.draft.markdown,truncated:true};assert.equal(await a.saveOwnedArchiveExport(request),'unverified');
  const before=writes;reply='lost';assert.equal(await a.saveOwnedArchiveExport(request),'unverified');assert.equal(writes,before+1);
  readback={content:request.draft.markdown,truncated:false};
  assert.equal(await a.verifyOwnedArchiveExport(request.token,archive,destination,request.draft.markdown,request.isCurrent),true);
  assert.equal(writes,before+1,'Check exact file is read-only');
  for(const file of ['features/agent/local-note-review-sheet.tsx','features/agent/local-knowledge-sheet.tsx']){
    const source=read(file);
    assert.match(source,/Save to Archive/);assert.match(source,/ArchiveExportPicker/);
    assert.doesNotMatch(source,/startCloudAgentJob|streamChatCompletion/);
  }
  const picker=read('features/agent/archive-export-picker.tsx');
  assert.match(picker,/Create new file and verify/); assert.match(picker,/Check exact file in archive/);
  console.log('PASS reviewed private archive export: owned targets, folders, UTF-8 cap, no overwrite, single POST and exact readback.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
