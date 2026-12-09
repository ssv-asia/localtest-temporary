const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const read=p=>fs.readFileSync(p,'utf8');
function load(path, modules={}) {
  const exports={};
  vm.runInNewContext(ts.transpileModule(read(path),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,
    {exports,require:p=>{assert.ok(Object.hasOwn(modules,p),p);return modules[p];},URL});
  return exports;
}
const contract=load('features/auth/ios-review-contract-proposal.ts');
const req=load('features/auth/ios-review-transport-staged.ts',{'./ios-review-contract-proposal':contract});
const helper=load('features/auth/ios-deletion-recovery.ts',{'./ios-review-contract-proposal':contract});
const uuid='5efa2536-b63b-48bd-8af8-f33570230191';
const scoped='separate-scoped-receipt-token';
const marker={owner:'member@example.com',requestId:uuid};
const terminal={operationId:uuid,statusToken:scoped,state:'completed',appleRevocation:'manual_required'};
(async()=>{
  for(const state of ['pending','completed','needs_attention']) {
    const started=contract.decodeDeletionStart(202,{...terminal,state},true,uuid);
    assert.equal(started.state,state);
    assert.equal(started.appleRevocation,state==='completed'?'manual_required':undefined);
  }
  assert.equal(contract.decodeDeletionStart(200,terminal,true,uuid),null);
  assert.equal(contract.decodeDeletionStart(202,terminal,false,uuid),null);
  assert.equal(contract.decodeDeletionStart(202,terminal,true,'different-uuid'),null);
  assert.equal(contract.decodeDeletionStart(202,{...terminal,state:'unknown'},true,uuid),null);
  assert.equal(contract.decodeDeletionStart(202,{...terminal,statusToken:''},true,uuid),null);
  const store=new Map([[helper.IOS_DELETION_ATTEMPT_KEY,JSON.stringify(marker)]]);
  const view=account=>helper.readIosDeletionRecovery({getItemAsync:async k=>store.get(k)??null},account);
  let restored=await view(marker.owner);
  assert.equal(restored.attempt.requestId,uuid);
  assert.equal(restored.receipt,null,'an attempt is not a receipt or pending status');
  store.set(helper.IOS_DELETION_RECEIPT_KEY,JSON.stringify({owner:marker.owner,operationId:uuid,statusToken:scoped,state:'completed'}));
  restored=await view('MEMBER@example.com');
  assert.equal(restored.receipt.statusToken,scoped);
  assert.equal(restored.receipt.state,undefined,'never seed status from SecureStore');
  assert.equal((await view('other@example.com')).receipt,null);
  assert.equal((await view()).receipt.statusToken,scoped,'signed-out device may use its actual receipt');
  store.set(helper.IOS_DELETION_ATTEMPT_KEY,'malformed');
  assert.equal((await view()).receipt.statusToken,scoped,'valid scoped receipt survives broken attempt metadata');
  assert.equal((await view()).unreadable,true);
  store.set(helper.IOS_DELETION_RECEIPT_KEY,JSON.stringify({operationId:uuid,statusToken:scoped}));
  assert.equal((await view(marker.owner)).receipt,null,'legacy receipt cannot be bound to arbitrary signed-in account');
  assert.equal((await view()).receipt.statusToken,scoped);
  const calls=[];
  const gateway=req.createStagedIosReviewClient('https://fixture.invalid',async (url,opts)=>{
    calls.push({url,opts});return {status:opts.method==='GET'?200:202,json:async()=>terminal};
  });
  const replay=await gateway.beginDeletion('account-bearer','proof-bearer',uuid,true);
  assert.equal(replay.state,'completed');
  assert.equal(calls.length,1);
  assert.equal((await gateway.readDeletionStatus(replay.statusToken,replay.operationId)).appleRevocation,'manual_required');
  assert.equal(calls[1].opts.method,'GET');assert.equal(calls[1].opts.headers.Authorization,'Bearer '+scoped);
  const ui=read('features/auth/ios-account-deletion-form.tsx');
  assert.match(ui,/if \(prior.attempt\) \{ setAttempt\(prior.attempt\); return; \}[\s\S]+api.beginDeletion\(/);
  assert.match(ui,/authorizeDeletionFromRecentSession[\s\S]+JSON.stringify\(marker\)[\s\S]+setConfirmation\(''\)[\s\S]+api.beginDeletion\(/);
  assert.match(ui,/const marker = \{ owner, requestId \};/);
  assert.match(ui,/setVerification\(next\)/);
  assert.doesNotMatch(ui,/setVerification\(accepted\)|setVerification\(replay\)|setStatus\('completed'\)/);
  assert.match(ui,/Support reference: \{attempt.requestId\}/);
  console.log('PASS iOS deletion recovery: exact typed 202, matching scoped GET only, no repeated destructive POST, legacy receipt safe, and request-only support reference.');
})().catch(e=>{console.error(e);process.exitCode=1;});
