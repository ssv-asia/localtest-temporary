const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const auto = 'openrouter/unlimited';
const first = 'expert-ai/klm-120b';
const dynamic = 'expert-ai/catalog-admin-pick';
const paths = ['lib/agent-model-catalog.ts','features/agent/cloud-agent-config.ts','features/agent/components/agent-chat-gateway-runtime.tsx','features/workspace/components/prompt-input/mobile-model-sheet.tsx','features/workspace/components/prompt-input/toolbar.tsx','features/workspace/components/prompt-input/index.tsx','packages/pi-client/src/hooks/use-agent-config.ts','packages/pi-client/src/types/stream-events.ts'];
const sources = Object.fromEntries(paths.map(p=>[p,fs.readFileSync(p,'utf8')]));
function evaluate(path, loader, globals={}) {
 const out=ts.transpileModule(sources[path],{fileName:path, compilerOptions:{ target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React },reportDiagnostics:true});
 assert.deepEqual(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
 const exports={};if(loader) vm.runInNewContext(out.outputText,{exports,require:loader,AbortController,...globals});return exports;
}
paths.forEach(p=>evaluate(p));
let observedRequest;
let response;
const catalog=evaluate(paths[0],()=>({resilientFetch:async (...args)=>{observedRequest=args; return response;}}));
const payload=(ids,entitlement='max')=>({ok:true,entitlement,models:ids.map(id=>({id,label:id,description:'Description'}))});
const modelList=ids=>Array.from(catalog.parseAgentModelCatalog(payload(ids)).models,m=>m.id);
assert.deepEqual(modelList([auto,first,first,dynamic,'deepseek/provider-id','https://provider','expert-ai/../oops']),[auto,first,dynamic]);
assert.deepEqual(modelList([]),[auto]);
assert.throws(()=>catalog.parseAgentModelCatalog({ok:true,models:null}));
assert.throws(()=>catalog.parseAgentModelCatalog({ok:false,models:[]}));

function setup(strict = false) {
 let cursor=0;const cells=[];const effects=[];const calls=[];
 const react={
  useMemo(fn,deps){const key=cursor++;const seen=cells[key];if(seen&&seen[0].length===deps.length&&seen[0].every((x,i)=>Object.is(x,deps[i])))return seen[1];const value=fn();cells[key]=[deps,value];return value;},
  useCallback(fn,deps){return react.useMemo(()=>fn,deps);},
  useRef(initial){return react.useMemo(()=>({current:initial}),[]);},
  useState(initial){const key=cursor++;if(!(key in cells))cells[key]=initial;return [cells[key],v=>{cells[key]=typeof v==='function'?v(cells[key]):v;}];},
  useEffect(fn,deps){const key=cursor++;const old=cells[key];if(!old||old.deps.length!==deps.length||old.deps.some((x,i)=>!Object.is(x,deps[i]))){effects.push(()=>{old?.cleanup?.();cells[key]={deps,cleanup:fn()};});}},
 };
 const nativeLoader=(token,signal)=>new Promise((resolve,reject)=>calls.push({token,signal,resolve:body=>resolve(catalog.parseAgentModelCatalog(body)),reject}));
 const h=evaluate(paths[1],name=>name==='react'?react:{...catalog,loadAgentModelCatalog:nativeLoader});
 let args=['a@ssv.asia','a-token','max'];
 return {calls,render(next){if(next)args=next;cursor=0;const out=h.useCloudAgentConfig(...args, strict);while(effects.length)effects.shift()();return out;}};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
 response={ok:true,json:async()=>payload([first,dynamic])};
 const result=await catalog.loadAgentModelCatalog('app-account-token');
 assert.equal(observedRequest[0],'/v1/agent/models');
 assert.equal(observedRequest[1].headers.Authorization,'Bearer app-account-token');
 assert.equal(observedRequest[2].retries,0);
 assert.equal(result.models[2].id,dynamic);
 response={ok:false,json:async()=>({})};
 await assert.rejects(catalog.loadAgentModelCatalog('app-account-token'));

 const h=setup();
 let active=h.render();
 assert.equal(active.modelIdForToken('a-token'),auto);assert.equal(active.models.length,1);
 await assert.rejects(active.setModel({provider:'Expert AI',modelId:first}));
 h.calls[0].resolve(payload([first,dynamic]));await flush();active=h.render();
 assert.equal(active.state.model.name,'Expert AI');
 await assert.rejects(active.setModel({provider:'External',modelId:first}));
 await assert.rejects(active.setModel({provider:'Expert AI',modelId:'expert-ai/undisclosed'}));
 await active.setModel({provider:'Expert AI',modelId:dynamic});
 assert.equal(active.modelIdForToken('a-token'),dynamic);
 assert.equal(active.modelIdForToken('other-token'),auto);
 const reloaded=active.reload();
 assert.equal(active.reload(),reloaded,'a second refresh does not duplicate the fetch');
 assert.equal(active.modelIdForToken('a-token'),auto,'revalidation fails closed');
 h.calls[1].resolve(payload([first,dynamic]));await reloaded;active=h.render();
 assert.equal(active.modelIdForToken('a-token'),dynamic,'valid explicit choice survives successful same-entitlement refresh');
 const downgraded=active.reload();
 h.calls[2].resolve(payload([first,dynamic],'pro'));await downgraded;active=h.render();
 assert.equal(active.modelIdForToken('a-token'),auto,'identical model set still resets when effective entitlement changes');
 await active.setModel({provider:'Expert AI',modelId:first});
 const stale=active.reload();
 const oldSet=active.setModel;
 active=h.render(['b@ssv.asia','b-token','community']);
 assert.equal(h.calls[3].signal.aborted,true);
 assert.equal(active.modelIdForToken('a-token'),auto);
 assert.equal(active.modelIdForToken('b-token'),auto);
 await assert.rejects(oldSet({provider:'Expert AI',modelId:first}));
 h.calls[3].resolve(payload([first]));await stale;
 h.calls[4].resolve(payload([dynamic],'community'));await flush();active=h.render();
 assert.deepEqual(Array.from(active.models,m=>m.id),[auto,dynamic]);
 await assert.rejects(active.setModel({provider:'Expert AI',modelId:first}));
 await active.setModel({provider:'Expert AI',modelId:dynamic});
 const missing=active.reload();h.calls[5].reject(Error('404'));await missing;active=h.render();
 assert.ok(active.error?.includes('Only Expert AI is available'));assert.equal(active.modelIdForToken('b-token'),auto);
 const revoked=active.reload();h.calls[6].resolve(payload([],'community'));await revoked;active=h.render();
 assert.deepEqual(Array.from(active.models,m=>m.id),[auto]);
 const ios=setup(true);
 let v=ios.render();
 ios.calls[0].resolve(payload([first,dynamic])); await flush(); v=ios.render();
 await v.setModel({provider:'Expert AI',modelId:first});
 assert.equal(v.modelIdForToken('a-token'),first,'iOS keeps exact entitled KLM ID');
 const pending= v.reload();
 assert.throws(()=>v.modelIdForToken('a-token'),/Checking the selected model/);
 ios.calls[1].resolve({ok:true,entitlement:'community',models:[{id:first,label:'KLM',eligible:false},{id:dynamic,label:'Catalog pick'}]});
 await pending;v=ios.render();
 assert.deepEqual(Array.from(v.models,m=>m.id),[auto,dynamic]);
 assert.throws(()=>v.modelIdForToken('a-token'),/no longer verified/);
 await v.setModel({provider:'Expert AI',modelId:auto});
 assert.equal(v.modelIdForToken('a-token'),auto);
 assert.match(sources[paths[2]],/startCloudAgentJob\(\{[^\n]*model: requestModel/s);
 assert.match(sources[paths[2]],/streamChatCompletion\(history,[\s\S]{1,140}model: requestModel/);
 assert.match(sources[paths[2]],/modelIdForToken\(activeToken\)/);
 assert.match(sources[paths[2]],/modelIdForToken\(token\)/);
 assert.match(sources[paths[2]],/allowPairedTools \|\| requestModel !== RECOMMENDED_AGENT_MODEL_ID \? \{ options: \{ agentRequest: true \}/);
 assert.match(sources[paths[3]],/isGateway \? null : useAuthStore/);
 assert.match(sources[paths[4]],/activeDropdown === "model" && isGateway\) void reloadModels\(\)/);
 assert.match(sources[paths[5]],/Direct paired runs use the computer’s own model/);
 console.log('PASS Agent model catalog: authenticated fetch, safe namespace and dedupe, dynamic IDs, recommendation and failure fallback, entitlement/account isolation, stale response/selection guards, and both Gateway transports.');
})().catch(error=>{console.error(error);process.exitCode=1;});
