const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const ts = require('typescript');
function compile(name, req) {
  const values = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(name,'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
    {exports:values, require:req, URL});
  return values;
}
const decoders=compile('features/auth/ios-review-contract-proposal.ts',()=>{throw Error('unexpected import')});
const { createStagedIosReviewClient }=compile('features/auth/ios-review-transport-staged.ts',()=>decoders);
const account='example-account-session';
const scoped='scope-operation-token';
const grant='test-deletion-grant';
const uuid='5efa2536-b63b-48bd-8af8-f33570230191';
const capability={aiConsentVersion:'v2',supportsVerifiedDeletion:true,supportsFullIosAiConsent:true};
const consent={policyVersion:'v2',accepted:true,categories:['Text'],recipients:[{name:'Verified test processor',purpose:'Answer'}],policyUrl:'https://ssv.asia/privacy-policy/'};
const deletion={state:'pending',operationId:'delete-1',statusToken:scoped};
function mock(...responses) {
  const seen=[];
  const fn=async (url, input)=>{
    seen.push({ url, ...input });
    const item=responses.shift();
    assert.ok(item,'Unexpected extra network call');
    if (item === 'timeout') throw Error('timeout');
    return {status:item[0],json:async()=>item[1]};
  };
  return { seen, client:createStagedIosReviewClient('https://staging.example.com/',fn) };
}
(async () => {
  assert.throws(()=>createStagedIosReviewClient('http://staging.example.com/',()=>{}),{code:'unavailable'});
  let q=mock([200,capability],[204],[200,consent]);
  assert.equal((await q.client.decideConsent(account,'v2','accept')).accepted,true);
  assert.equal(q.seen.length,3);
  assert.equal(q.seen[1].body,'{"policyVersion":"v2","decision":"accept"}');
  assert.equal(q.seen[1].redirect,'error');
  assert.equal(q.seen[1].cache,'no-store');
  assert.equal(q.seen[1].headers.Authorization,'Bearer '+account);
  q=mock([200,capability],[204],[200,{...consent,accepted:false}]);
  assert.equal((await q.client.decideConsent(account,'v2','withdraw')).accepted,false);
  q=mock([200,capability]);
  await assert.rejects(q.client.decideConsent(account,'v1','accept'),{code:'version_changed'});
  assert.equal(q.seen.length,1);
  q=mock([200,capability],[409,{}]);
  await assert.rejects(q.client.decideConsent(account,'v2','accept'),{code:'version_changed'});
  assert.equal(q.seen.length,2);
  q=mock([404,{}]);
  await assert.rejects(q.client.readConsent(account),{code:'unsupported'});
  q=mock();
  await assert.rejects(q.client.beginDeletion(account,grant,uuid,false),{code:'unsupported'});
  assert.equal(q.seen.length,0);
  q=mock([200,{...capability,supportsVerifiedDeletion:'true'}]);
  await assert.rejects(q.client.beginDeletionVerification(account),{code:'unsupported'});
  assert.equal(q.seen.length,1);
  q=mock([200,{ok:true}]);
  await assert.rejects(q.client.beginDeletion(account,grant,uuid,true),{code:'invalid_receipt'});
  assert.ok(!q.seen.some(x=>x.url.endsWith('/account/delete')));
  q=mock('timeout');
  await assert.rejects(q.client.beginDeletion(account,grant,uuid,true),{code:'unavailable'});
  assert.equal(q.seen.length,1,'no duplicate POST, no fallback');
  q=mock([200,capability],[200,{challengeId:'fixture-challenge'}],[200,{deletionGrant:grant}],[202,deletion],[200,{operationId:'delete-1',state:'pending'}],[200,{operationId:'delete-1',state:'completed'}]);
  const challenge = await q.client.beginDeletionVerification(account);
  assert.equal(challenge, 'fixture-challenge');
  assert.equal(await q.client.verifyDeletionCode(account, challenge, '123456'), grant);
  const started=await q.client.beginDeletion(account,grant,uuid,true);
  assert.equal(started.state,'pending');
  assert.equal(q.seen[3].headers['Idempotency-Key'], uuid);
  assert.equal(q.seen[3].headers['X-Deletion-Grant'], grant);
  assert.equal(q.seen[3].body,undefined,'no user data in deletion body');
  assert.equal((await q.client.readDeletionStatus(started.statusToken,started.operationId)).state,'pending');
  assert.equal((await q.client.readDeletionStatus(started.statusToken,started.operationId)).state,'completed');
  assert.equal(q.seen[4].headers.Authorization,'Bearer '+scoped);
  assert.equal(new URL(q.seen[4].url).search,'');
  q=mock([200,{operationId:'delete-2',state:'completed'}]);
  await assert.rejects(q.client.readDeletionStatus(scoped,'delete-1'),{code:'invalid_receipt'});
  assert.match(fs.readFileSync('app/simple-chat.tsx','utf8'),/useVerifiedIosConsent/);
  console.log('PASS staged iOS review mock transport, consent metadata and replacement, explicit deletion and scoped receipts.');
})().catch(err=>{console.error(err);process.exitCode=1});
