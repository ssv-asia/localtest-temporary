const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const read = path => fs.readFileSync(path, 'utf8');
function compile(path, modules = {}, extra = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(read(path), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
    {exports, require: name => { assert.ok(Object.hasOwn(modules,name), name); return modules[name]; }, URL, console, Date, ...extra});
  return exports;
}
const decoders = compile('features/auth/ios-review-contract-proposal.ts');
const {createStagedIosReviewClient} = compile('features/auth/ios-review-transport-staged.ts',{'./ios-review-contract-proposal':decoders});
const now = Math.floor(Date.now()/1000);
const claims = {e:'member@example.com',exp:now+3000,t:'researcher',u:'test-ghost-user',sid:'1'.repeat(32),g:1,se:9};
const token = c => Buffer.from(JSON.stringify(c)).toString('base64url')+'.fakesignature';
const baseToken = token(claims);
const scoped = token({...claims,sid:'2'.repeat(32), scope:'ios-ai-consent-v1',exp:claims.exp-1});
const otherAccount = {...claims,e:'other@example.com',sid:'3'.repeat(32)};
const account = (key = baseToken, email = claims.e) => ({token:key,email,tier:'researcher',expiresAt:claims.exp});
const defer = () => { let resolve,reject; const promise = new Promise((a,b)=>{resolve=a;reject=b;}); return {promise,resolve,reject}; };
function fixture(row = account(), os = 'ios') {
  const flags = {errors: new Set(), response: null};
  let stored = row ? JSON.stringify(row) : null;
  const keys = [];
  const mocked = {
    'react-native': {Platform:{OS:os}},
    'expo-linking':{}, 'expo-web-browser':{},
    '@/features/auth/ios-review-contract-proposal':decoders,
    './gateway-client':{GATEWAY_BASE_URL:'https://fixture.test',GATEWAY_HOSTS:['https://fixture.test'],resilientFetch:async()=>({ok:true,status:200,json:async()=>({ok:true,token:token(otherAccount),email:otherAccount.e})})},
    'expo-secure-store':{
      getItemAsync: async k=>{keys.push(k);return stored;},
      setItemAsync: async(k,v)=>{keys.push(k); const next=JSON.parse(v); if(flags.errors.has(next.iosAiUpgradePending?'mark':'write'))throw Error('fixture disk full'); stored=v;},
      deleteItemAsync:async k=>{keys.push(k);stored=null;}},
  };
  class MockXhr {
    open() {} setRequestHeader() {} abort() {}
    async send() {
      const response=flags.response ? await flags.response.promise : {status:200,body:{ok:true,token:token(otherAccount),email:otherAccount.e}};
      this.status=response.status; this.responseText=JSON.stringify(response.body??{}); this.readyState=4; this.onreadystatechange();
    }
  }
  const load = () => compile('lib/auth.ts',mocked,{XMLHttpRequest:MockXhr, AbortController, setTimeout,clearTimeout});
  return { load, get stored() {return JSON.parse(stored);}, flags, keys };
}
async function runtime() {
  const f = fixture(); const auth = f.load();
  assert.equal(auth.isIosAiScopedToken(baseToken),false);
  assert.equal(auth.isIosAiScopedToken(scoped),true);
  let notices=0,calls=0;
  auth.subscribeIosAiSessionRotation((prev,next)=>{notices++; assert.equal(f.stored.token,scoped);assert.equal(next.token,scoped);assert.equal(prev,baseToken);});
  const network=defer(), seen=defer();
  const first=auth.rotateIosAiSession(baseToken, () => {calls++;assert.equal(f.stored.iosAiUpgradePending,true);seen.resolve();return network.promise;});
  const second=auth.rotateIosAiSession(baseToken, () => {calls++;throw Error('duplicate');});
  assert.strictEqual(first,second);
  await seen.promise;
  assert.equal((await auth.getSession()).token,baseToken);
  network.resolve(scoped);
  await first;
  assert.equal(calls,1);assert.equal(notices,1);assert.equal(f.stored.token,scoped);
  assert.equal((await f.load().getSession()).token,scoped);
  await auth.rotateIosAiSession(scoped, () => {throw Error('already scoped cannot POST again');});
  let y = fixture(); let a = y.load();
  y.flags.errors.add('mark');
  await assert.rejects(a.rotateIosAiSession(baseToken,()=>{throw Error('should not POST');}),{reason:'storage'});
  assert.equal(y.stored.iosAiUpgradePending,undefined);
  y.flags.errors.clear(); y.flags.errors.add('write');
  await assert.rejects(a.rotateIosAiSession(baseToken,async()=>scoped),{reason:'reauthenticate'});
  assert.equal(y.stored.iosAiUpgradePending,true);
  y.flags.errors.clear();
  await assert.rejects(y.load().rotateIosAiSession(baseToken,()=>{++calls;return Promise.resolve(scoped);}),{reason:'reauthenticate'});
  assert.equal(calls,1);
  for (const bad of [null, 'nonsense', token({...claims,e:'another@example.net',scope:'ios-ai-consent-v1',sid:'2'.repeat(32)}), token({...claims,scope:'ios-ai-consent-v1',sid:'2'.repeat(32),exp:claims.exp+5})]) {
    y=fixture(); a=y.load();
    await assert.rejects(a.rotateIosAiSession(baseToken,async()=>bad),{reason:'reauthenticate'});
    assert.equal(y.stored.token,baseToken);
    assert.equal(y.stored.iosAiUpgradePending,true);
  }
  y=fixture(account(token({...claims,sid:null})));a=y.load();
  await assert.rejects(a.rotateIosAiSession(y.stored.token,()=>{++calls;return Promise.resolve(scoped);}),{reason:'reauthenticate'});
  assert.equal(y.stored.iosAiUpgradePending,undefined);assert.equal(calls,1);
  y=fixture(); a=y.load();
  y.flags.response=defer();
  const restore=a.restoreSession();
  await new Promise(resolve=>setImmediate(resolve));
  await a.rotateIosAiSession(baseToken,async()=>scoped);
  y.flags.response.resolve({status:401});
  assert.equal((await restore).token,scoped,'Stale predecessor rejection must not clear the rotated sign-in');
  for (const action of ['signOut','signInWithGoogleIdToken']) {
    y=fixture(); a=y.load(); const entered=defer(); const late=defer();
    const run=a.rotateIosAiSession(baseToken,()=>{entered.resolve();return late.promise;});
    await entered.promise;
    await a[action]('fake-identity');
    late.resolve(scoped);
    await assert.rejects(run,{reason:'session_changed'});
    assert.equal(y.stored?.token??null,action==='signOut'?null:token(otherAccount));
  }
}
(async () => {
  await runtime();
  let cap={supportsFullIosAiConsent:true,aiConsentVersion:'v2'};
  const req=[];
  const client=createStagedIosReviewClient('https://fixture.test', async (url,opts)=>{
    req.push({url,opts});
    const isSwap=url.endsWith('/v1/ai/session');
    return {status:200,json:async()=>isSwap?{scope:'ios-ai-consent-v1',token:scoped}:cap};
  });
  assert.equal(await client.canUpgradeAiSession(baseToken),false);
  cap={...cap,supportsIosAiSessionUpgrade:true};
  assert.equal(await client.canUpgradeAiSession(baseToken),true);
  assert.equal(await client.upgradeAiSession(baseToken),scoped);
  assert.equal(req[2].opts.method,'POST');
  assert.equal(req[2].opts.headers.Authorization,'Bearer '+baseToken);
  assert.equal(req[2].opts.body,undefined);
  assert.equal(req[2].opts.redirect,'error');
  assert.match(read('features/auth/use-verified-ios-consent.ts'),/if \(!isIosAiScopedToken\(token\)\) \{[\s\S]*?await gateway\.canUpgradeAiSession[\s\S]*?await rotateIosAiSession[\s\S]*?return;[\s\S]*?await gateway\.readConsent/);
  assert.match(read('app/simple-chat.tsx'),/subscribeIosAiSessionRotation\(\(previousToken, next\) => \{[\s\S]*?current\?\.token === previousToken \? next : current/);
  assert.match(read('features/auth/ios-ai-consent-modal.tsx'),/action\('Sign in again', onReauthenticate\)/);
  console.log('PASS iOS scope: fail-closed capability, request without draft, durable rotation, stale sign-in/out race, restart and safe reauthentication.');
})().catch(err=>{console.error(err);process.exitCode=1;});
