const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const c={};
new Function('exports',ts.transpileModule(fs.readFileSync('features/writing/vault-lookup-contract.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(c);
assert.deepEqual(c.parseVaultLookup('/aec shear strength'),{vault:'aec',query:'shear strength'});
assert.deepEqual(c.parseVaultLookup('Search the private ssv vault for draft note'),{vault:'ssv',query:'draft note'});
assert.deepEqual(c.parseVaultLookup('/ssv\nprivate draft'),{vault:'ssv',query:'private draft'});
assert.equal(c.parseVaultLookup('Describe AEC standards'),null);
assert.equal(c.parseVaultLookup('/ssv-editor'),null);
assert.deepEqual(c.decodeVaultCards({ok:true,vault:'ssv',aiSynthesis:false,results:[{source:'note',excerpt:'source material',secret:'ignored'}]},'ssv'),[{source:'note',excerpt:'source material'}]);
assert.throws(()=>c.decodeVaultCards({ok:true,vault:'aec',aiSynthesis:false,results:[]},'ssv'));
assert.throws(()=>c.decodeVaultCards({ok:true,vault:'ssv',aiSynthesis:true,results:[]},'ssv'));
const simple=fs.readFileSync('app/simple-chat.tsx','utf8');
const agent=fs.readFileSync('features/agent/components/agent-chat-gateway-runtime.tsx','utf8');
const sheet=fs.readFileSync('features/writing/ios-vault-lookup.tsx','utf8');
assert.match(simple,/if \(vaultIntent\.vault === 'ssv'\) \{\s*await lookupIosVault\(vaultIntent\);\s*return;/);
assert.match(simple,/if \(inlineAec\?\.vault === 'aec'\) \{[\s\S]*?await requestInlineAecAnswer\(inlineAec.query, token, deadline.signal\);[\s\S]*?if \(answer\)[\s\S]*?content: inlineAec.query/);
assert.match(agent,/if \(vaultIntent\?\.vault === 'ssv'\) \{[\s\S]*?await vaultLookup\.lookup\(vaultIntent\);\s*return;/);
assert.match(agent,/if \(inlineAec\) \{[\s\S]*?await requestInlineAecAnswer\(inlineAec\.query, activeToken, controller\.signal\)[\s\S]*?if \(answer\)[\s\S]*?localOnly: true[\s\S]*?return null;[\s\S]*?text: inlineAec\.query/);
assert.doesNotMatch(sheet,/streamChatCompletion|saveChat|AsyncStorage|decision: 'accept'/);
assert.match(sheet,/getSession\(\)[\s\S]*?\/v1\/vault\/search[\s\S]*?getSession\(\)/);
const status=fs.readFileSync('components/aec-knowledge-section.tsx','utf8');
assert.match(status,/readIosAecSettingsStatus/);
assert.match(fs.readFileSync('features/writing/ios-aec-settings-status.ts','utf8'),/\/v1\/vault\/access/);
assert.doesNotMatch(status.slice(status.indexOf('const IosAECKnowledgeSection'),status.indexOf('const ConnectedAECKnowledgeSection')), /setInterval|\/mcp\/me/);

const now=Date.now();
const approval={ok:true,vault:'ssv',policyVersion:'vault-v1',approvalToken:'opaque-one-use',
  expiresAt:new Date(now+120000).toISOString(),recipients:[{name:'OpenRouter',purpose:'Answer the requested question'}],
  dataCategories:['Question and matching excerpts']};
assert.equal(c.decodeVaultApproval(approval,'ssv',now).approvalToken,'opaque-one-use');
assert.throws(()=>c.decodeVaultApproval(approval,'aec',now));
assert.throws(()=>c.decodeVaultApproval({...approval,expiresAt:now},'ssv',now));
assert.throws(()=>c.decodeVaultApproval({...approval,recipients:[{name:'Other',purpose:'Unknown'}]},'ssv',now));
assert.deepEqual(c.decodeVaultAnswer({ok:true,vault:'aec',aiSynthesis:true,answer:'Grounded result',sources:[{index:3,source:'Standard',excerpt:'not retained'}]},'aec'),{answer:'Grounded result',sources:[{index:3,source:'Standard'}]});
assert.throws(()=>c.decodeVaultAnswer({ok:true,vault:'ssv',aiSynthesis:true,answer:'Unnamed source',sources:[]},'ssv'));
assert.match(sheet,/body:JSON\.stringify\(mode === 'prepare' \? base\.intent : \{approvalToken:approval!\.approvalToken,decision:'accept'\}\)/);
assert.match(sheet,/onPress=\{\(\)=>\{void synthesize\('accept'\);\}\}/);
assert.match(sheet,/onPress=\{dismissApproval\}/);
console.log('PASS scoped iOS vault lookup: explicit command, bounded excerpts, session changes, and no model/history fallthrough.');

async function checkSessionRaces() {
  let hookState = null, issuedToken = 'signed-session', sessionChecks = [], requests = [], effects = [];
  const env = {
    react: {
      useCallback: fn => fn, useEffect: fn => { effects.push(fn); },
      useRef: initial => refs[index++] ??= { current: initial },
      useState: initial => [hookState ?? initial, value => { hookState = value; }],
    },
    'react-native': { Keyboard:{ dismiss() {} }, StyleSheet:{ create:styles=>styles } },
    '@/lib/auth': {
      getSession: async () => ({token: sessionChecks.shift() ?? issuedToken}),
      isIosAiScopedToken: token => token === issuedToken,
    },
    '@/lib/gateway-client': {GATEWAY_BASE_URL:'https://gateway.example.invalid'},
    '@/constants/theme': {}, './vault-lookup-contract':c,
  };
  const fetcher = async (url, options) => {
    requests.push([url, options]);
    return new Response(JSON.stringify({
      ok:true,vault:'ssv',aiSynthesis:false,aiSynthesisReady:true,
      results:[{source:'Fixture private note',excerpt:'Fixture private excerpt'}],
    }));
  };
  const out = {};
  const js = ts.transpileModule(sheet,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
  new Function('exports','require','fetch',js)(out, name=>env[name],fetcher);
  let refs = [], index = 0;
  const render = () => { index = 0; effects = []; return out.useIosVaultLookup(issuedToken, 'turn-a'); };
  const intent={vault:'ssv',query:'fixture note'};
  sessionChecks.push('different-session');
  await render().lookup(intent);
  assert.equal(requests.length,0,'do not send the query when the active identity has changed');
  assert.equal(hookState.busy,undefined);
  assert.match(hookState.error,/Sign in again/);
  sessionChecks.push(issuedToken,'different-session');
  await render().lookup(intent);
  assert.equal(requests.length,1);
  assert.equal(hookState.cards,undefined,'discard in-flight private results after switching accounts');
  assert.match(hookState.error,/Sign in again/);
  await render().lookup(intent);
  assert.equal(hookState.cards.length,1);
  sessionChecks.push('different-session');
  await render().synthesize('prepare');
  assert.equal(requests.length,2,'the lookup never triggers synthesis or an approval fetch for a stale session');
  assert.equal(hookState.cards,undefined,'discard existing private cards when the signing session changes');
  assert.equal(hookState.busy,undefined);
}
checkSessionRaces().then(() => console.log('PASS stale iOS vault sessions stop loading and discard excerpts.'))
  .catch(error => { console.error(error); process.exitCode=1; });
