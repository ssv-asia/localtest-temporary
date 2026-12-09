const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const source=fs.readFileSync('lib/aec-knowledge-service.ts','utf8');
const exportsStub={};
new Function('require','exports','fetch',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(
  name => name==='react-native' ? {Platform:{OS:'ios'}} : {}, exportsStub, () => assert.fail('A cached AEC link must not send a request on iOS'));
const aec=exportsStub.AECKnowledgeService;
(async()=>{
  await assert.rejects(aec.checkStatus('x'),/not available on iOS/);
  await assert.rejects(aec.activate('x'),/not available on iOS/);
  await assert.rejects(aec.queryMCPBalance('https://example.test/cached'),/not available on iOS/);
  let err;
  await aec.queryMCP('https://example.test/cached','private draft',()=>assert.fail('unexpected text'),()=>assert.fail('unexpected success'),e=>{err=e;});
  assert.match(err.message,/not available on iOS/);
  const settings=fs.readFileSync('components/aec-knowledge-section.tsx','utf8');
  assert.match(settings,/if \(Platform\.OS !== 'ios'\) return <ConnectedAECKnowledgeSection/);
  const chat=fs.readFileSync('app/simple-chat.tsx','utf8');
  assert.match(chat,/const shouldUseAEC = Platform\.OS !== 'ios' &&/);
  console.log('PASS unavailable iOS AEC: no status polling, activation, balance call, or direct egress through existing cached links.');
})().catch(err=>{console.error(err);process.exitCode=1;});
