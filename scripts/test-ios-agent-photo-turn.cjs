const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const read=p=>fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n');
const runtime='features/agent/components/agent-chat-gateway-runtime.tsx';
const payload='features/agent/ios-agent-photo-turn.ts';
const files=[runtime,payload,'lib/gateway-client.ts','features/workspace/components/prompt-input/index.tsx'];
for(const fileName of files){
 const transformed=ts.transpileModule(read(fileName),{fileName,reportDiagnostics:true,
   compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}});
 assert.deepEqual(transformed.diagnostics,[]);
 if(fileName!==payload)continue;
 const mod={};
 new Function('exports','require',transformed.outputText)(mod,()=>assert.fail('Pure photo payload cannot make network or picker calls.'));
 const image={type:'image_url',image_url:{url:'data:image/jpeg;base64,YWJj'}};
 assert.equal(mod.iosAgentPhotoRoute,'openrouter/unlimited');
 assert.deepEqual(mod.buildIosAgentPhotoTurn([image],'  '),[{
   role:'user',content:[{type:'text',text:'Analyze this photo and answer the question. This is a read-only photo turn: do not call tools or claim you saved, sent, or changed anything.\n\nDescribe the attached photo.'},image],
 }]);
 assert.equal(mod.buildIosAgentPhotoTurn([],'must not fallback'),null);
 assert.equal(mod.buildIosAgentPhotoTurn([image,image],'more'),null);
 assert.equal(mod.buildIosAgentPhotoTurn([{type:'image_url',image_url:{url:'file:///private/local.jpg'}}],'remote'),null);
 assert.equal(mod.buildIosAgentPhotoTurn([{type:'image_url',image_url:{url:'data:image/jpeg;base64,'+'Y'.repeat(560001)}}],''),null);
}
const text=read(runtime),photo=text.slice(text.indexOf('  const sendAgentPhoto'),text.indexOf('  const send = useCallback'));
assert.match(photo,/isIosAiScopedToken\(token\).*hasVerifiedPhotoConsent\(\)/s);
assert.match(photo,/getSession\(\)\)\?\.token!==token\|\|!stillCurrent\(\)/);
assert.match(photo,/streamChatCompletion\(messages,\{token,model:iosAgentPhotoRoute,singleAttempt:true/);
assert.match(photo,/onToolCalls:\(\)=>\{failed=true;/);
assert.doesNotMatch(photo,/startCloudAgentJob|runPaired|toolCalls\s*\(/);
assert.equal((photo.match(/localOnly:true/g)||[]).length,2);
assert.match(text,/purpose=\{reviewingAgentPhoto \? "photo" : undefined\}/);
assert.match(text,/if\(activeAgentPhoto\)\{await sendAgentPhoto\(text,activeAgentPhoto\);return;\}/);
assert.match(read('lib/gateway-client.ts'),/retries: singleAttempt \? 0 : 2, singleAttempt/);

const program=ts.createProgram(files,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,
  moduleResolution:ts.ModuleResolutionKind.Bundler,jsx:ts.JsxEmit.ReactJSX,baseUrl:process.cwd(),
  paths:{'@/*':['./*']},strict:true,skipLibCheck:true,noEmit:true});
const photoNames=/agentPhoto|reviewingAgentPhoto|photoRequestRef|photoPickerActive|hasExternalAttachment|singleAttempt|buildIosAgentPhotoTurn|iosAgentPhotoRoute|picked/i;
for(const filename of files){
  const source=program.getSourceFile(filename);
  assert.ok(source);
  const unexpected=program.getSemanticDiagnostics(source).filter(d=>{
    const msg=ts.flattenDiagnosticMessageText(d.messageText,' ');
    if ([2304,2552,2448,2454].includes(d.code)&&photoNames.test(msg))return true;
    if(filename===payload)return true;
    const start=d.start??0,line=source.getLineAndCharacterOfPosition(start).line;
    const from=source.getPositionOfLineAndCharacter(line,0),to=line+1<source.getLineAndCharacterOfPosition(source.end).line
      ?source.getPositionOfLineAndCharacter(line+1,0):source.end;
    return [2554,2339,2322,2741,2769,2345,18047,18048].includes(d.code)&&photoNames.test(source.text.slice(from,to));
  });
  assert.deepEqual(unexpected.map(d=>ts.flattenDiagnosticMessageText(d.messageText,' ')),[]);
}
assert.match(text,/useVerifiedIosConsent\(token \|\| undefined, agentConsentVisible, closeAgentConsent,\s*reviewingAgentPhoto \? "photo" : undefined\)/);
assert.match(text,/setAgentConsentVisible\(false\);setReviewingAgentPhoto\(false\)/);
assert.match(text,/if\(!reviewingAgentPhoto\)void agentConsent\.decide\('withdraw'\)/);

console.log('PASS Agent photo: reviewed one-image wire, no raw file URL or generic jobs, single attempt, local-only result, contextual consent and draft-preserving error.');
