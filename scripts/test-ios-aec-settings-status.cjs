const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const modulePath = 'features/writing/ios-aec-settings-status.ts';
const { outputText } = ts.transpileModule(fs.readFileSync(modulePath, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
});
const api = {};
new Function('exports', outputText)(api);
const token = 'scoped-session-a';
const ready = {
  ok:true, aec:true, ssv:false, aiSynthesis:false,
  availability:{aec:'ready',ssv:'not_entitled'}, aiSynthesisReady:{aec:true},
};
const { decodeVaultAccessStatus, readIosAecSettingsStatus, describeIosAecSettings } = api;
const pretty = (access, permission = 'accepted') => describeIosAecSettings({kind:'loaded', access, permission});
assert.deepEqual(decodeVaultAccessStatus(ready), {aec:'ready',ssv:'not_entitled',inlineAec:true});
const old = {...ready, aiSynthesisReady:undefined};
assert.equal(decodeVaultAccessStatus(old).inlineAec, false);
const quota = {freeRemaining:7,freeDaily:10,prepaidEnabled:false};
const withQuota = decodeVaultAccessStatus({...ready,...quota});
assert.deepEqual(withQuota.quota,{remaining:7,daily:10});
assert.deepEqual(pretty(withQuota).quota,{remaining:7,daily:10});
assert.equal(pretty(withQuota,'review').quota,undefined);
assert.equal(pretty(withQuota,'unavailable').quota,undefined);
assert.deepEqual(pretty(decodeVaultAccessStatus({...old,...quota,ssv:true,availability:{aec:'ready',ssv:'ready'}}),'review').quota,{remaining:7,daily:10});
assert.equal(decodeVaultAccessStatus({...old,...quota}).quota,undefined);
assert.equal(pretty(decodeVaultAccessStatus({...ready,...quota,freeRemaining:0})).headline,'Daily vault searches used');
assert.match(pretty({aec:'ready',ssv:'unavailable',inlineAec:true}).privateHint,/could not check the private/);
for (const invalid of [{freeRemaining:'7'}, {freeRemaining:11}, {freeRemaining:-1}, {freeRemaining:0.5},
  {freeDaily:0}, {freeDaily:Infinity}, {freeDaily:10.5}, {prepaidEnabled:true}, {prepaidEnabled:null}]) {
  assert.equal(decodeVaultAccessStatus({...ready,...quota,...invalid}).quota, undefined);
}

assert.match(pretty(decodeVaultAccessStatus(old)).headline, /not enabled/);
assert.throws(() => decodeVaultAccessStatus({...ready, aec:false}), /Unverified/);
assert.throws(() => decodeVaultAccessStatus({...ready, aiSynthesis:true}), /Unverified/);
assert.throws(() => decodeVaultAccessStatus({...ready, availability:{aec:'ready'}}), /Unverified/);
assert.match(pretty({aec:'empty',ssv:'empty',inlineAec:false}).description, /different from a single search/);
assert.match(pretty({aec:'empty',ssv:'empty',inlineAec:false}).privateHint, /not indexed/);
assert.equal(pretty({aec:'not_entitled',ssv:'not_entitled',inlineAec:false}).privateHint, undefined);
assert.match(pretty({aec:'unavailable',ssv:'ready',inlineAec:false}).privateHint, /\/ssv/);
assert.match(pretty({aec:'unavailable',ssv:'ready',inlineAec:false}).headline, /index unavailable/);
assert.match(pretty(decodeVaultAccessStatus(ready), 'review').headline, /sharing required/);
assert.match(pretty(decodeVaultAccessStatus(ready), 'unavailable').headline, /sharing not verified/);
assert.match(pretty(decodeVaultAccessStatus(ready)).description, /Simple Chat or Agent Mode/);
assert.match(pretty(decodeVaultAccessStatus(ready)).description, /no matches.*general answer/);

async function check({
  body=ready, httpStatus=200, headers='private, no-store', getToken=async()=>token,
  readPermission=async()=> 'accepted',
  signal=new AbortController().signal, beforeResponse, afterPermission, noFetch=false, noPermission=false,
}={}) {
  let fetched = 0, read = 0;
  const result = await readIosAecSettingsStatus({
    gateway:'https://gateway.example.test/',
    token, signal, currentToken:getToken,
    readPermission: async (requestToken, requestSignal) => {
      assert.equal(requestToken, token);
      assert.equal(requestSignal, signal);
      read++;
      const permission = await readPermission();
      afterPermission?.();
      return permission;
    },
    fetcher: async (url, options) => {
      assert.equal(url, 'https://gateway.example.test/v1/vault/access');
      assert.equal(options.method, 'GET');
      assert.equal(options.redirect, 'error');
      assert.equal(options.signal, signal);
      assert.equal(options.headers.Authorization, 'Bearer '+token);
      assert.equal(options.headers['Cache-Control'], 'no-store');
      assert.equal(options.body, undefined);
      fetched++;
      beforeResponse?.();
      return new Response(JSON.stringify(body), { status:httpStatus, headers:{'cache-control':headers} });
    },
  });
  assert.equal(fetched, noFetch ? 0 : 1);
  if (noPermission) assert.equal(read,0);
  return result;
}
(async () => {
  for (const currentPermission of ['accepted','review','unavailable']) {
    const outcome = await check({readPermission:async()=>currentPermission});
    assert.equal(outcome.kind, 'loaded');
    assert.equal(outcome.permission, currentPermission);
  }
  assert.deepEqual(await check({httpStatus:401,noPermission:true}), {kind:'reauthenticate'});
  assert.deepEqual(await check({httpStatus:503,noPermission:true}), {kind:'unavailable'});
  assert.deepEqual(await check({headers:'public, max-age=500',noPermission:true}), {kind:'unavailable'});
  assert.equal((await check({body:old,noPermission:true})).access.inlineAec,false);
  assert.deepEqual(await check({getToken:async()=> 'another-account',noFetch:true,noPermission:true}), {kind:'unavailable'});
  let current = token;
  const switchAccount = () => { current = 'another-account'; };
  const getToken = async () => current;
  assert.deepEqual(await check({getToken,beforeResponse:switchAccount,noPermission:true}), {kind:'unavailable'});
  current=token;
  assert.deepEqual(await check({getToken,afterPermission:switchAccount}), {kind:'unavailable'});
  const controller = new AbortController();
  assert.deepEqual(await check({signal:controller.signal,beforeResponse:()=>controller.abort(),noPermission:true}), {kind:'unavailable'});

  const settings = fs.readFileSync('components/aec-knowledge-section.tsx','utf8');
  const ios = settings.slice(settings.indexOf('const IosAECKnowledgeSection'),settings.indexOf('const ConnectedAECKnowledgeSection'));
  assert.match(ios,/!visible \|\| !token \|\| !scoped/);
  assert.match(ios,/readPermission: readCurrentIosAiPermission/);
  assert.match(ios,/currentToken: async \(\) => getActiveToken\(await getSession\(\)\)/);
  assert.match(ios,/disposed = true; clearTimeout\(timeout\); controller\.abort\(\)/);
  assert.match(ios,/result\?\.token === token/);
  assert.match(ios,/Included vault searches left today/);
  assert.doesNotMatch(ios,/<Switch|Prepaid queries/);
  assert.doesNotMatch(ios,/AECKnowledgeService\.|setInterval\(|\/mcp\/me|POST/);
  assert.match(fs.readFileSync('components/simple-chat-settings.tsx','utf8'),/<AECKnowledgeSection session=\{session\} visible=\{visible\}/);
  console.log('PASS iOS AEC Settings: scoped and read-only, current account, no-store and stale session checks, separates entitlement, AEC index, inline readiness, consent, and private vault');
})().catch((error) => {console.error(error);process.exitCode=1;});
