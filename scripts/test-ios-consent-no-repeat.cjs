const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const read = p => fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n');
let session = { token: 'scoped-a' };
let accepted=true, offline=false, pending=null, reads=0, writes=0;
const compiled = ts.transpileModule(read('features/auth/use-verified-ios-consent.ts'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText;
function fixture() {
  let i=0, slots=[], effects=[], listener, cleanups=[];
  const react = {
    useState(init) {
      const slot = slots[i++] ??= {value:init};
      return [slot.value, next=>{slot.value=typeof next==='function'?next(slot.value):next;}];
    },
    useRef(current) { return slots[i++] ??= {current}; },
    useCallback:f=>f,
    useEffect:f=>effects.push(f),
  };
  const mod = {};
  new Function('exports','require',compiled)(mod, name => {
    if(name==='react') return react;
    if(name==='react-native') return {Platform:{OS:'ios'},AppState:{addEventListener(_n,f){listener=f;return {remove(){}};}}};
    if(name==='@/lib/auth') return {getActiveToken:s=>s?.token??'',getSession:async()=>session,isIosAiScopedToken:t=>t.startsWith('scoped')};
    if(name==='@/lib/gateway-client') return {GATEWAY_BASE_URL:'https://fixture.invalid'};
    if(name==='./ios-review-transport-staged') return {createStagedIosReviewClient:()=>({
      async readForegroundConsent(token,signal) { reads++; if(pending) await pending;
        if(offline || signal.aborted || token!==session?.token) throw Error('unavailable');
        return { accepted, policyVersion:'current', categories:['Text'], recipients:[] }; },
      async readConsent(token,signal) { return this.readForegroundConsent(token,signal); },
      async decideConsent(){ writes++; throw Error('quiet verification must not write'); },
    })};
    return {};
  });
  return {mod,
    render(token, mount=false) { i=0; effects=[]; const result=mod.useVerifiedIosConsent(token,false,()=>assert.fail('quiet path closed a sheet')); if(mount) cleanups=effects.map(f=>f()); return result; },
    foreground(){listener('active');},
    unmount(){cleanups.forEach(f=>f?.());},
  };
}
(async()=>{
  let release;
  pending=new Promise(r=>{release=r;});
  const startup=fixture();
  const sendClosure=startup.render(session.token,true);
  assert.equal(sendClosure.accepted,false);
  const attempt=sendClosure.verifySilently();
  assert.equal(sendClosure.verifySilently(),attempt);
  await new Promise(setImmediate);
  assert.equal(reads,1,'cold launch and immediate explicit send join one read');
  release();
  assert.equal(await attempt,'accepted');
  pending=null;
  assert.equal(sendClosure.hasVerifiedConsent(),true,'async send must see the live permission before React rerenders');
  assert.equal(startup.render(session.token).state,null,'cold launch leaves consent sheet unopened');
  startup.unmount();

  session={token:'scoped-reinstall'};
  const restart=fixture();
  const chat=restart.render(session.token,true);
  assert.equal(await chat.verifySilently(),'accepted','same-account current receipt unlocks without reacceptance');
  assert.equal(restart.render(session.token).accepted,true);
  await restart.mod.requireVerifiedIosAgentConsent();
  await restart.mod.requireVerifiedIosAgentConsent(true);
  accepted=false;
  restart.foreground();
  assert.equal(await chat.verifySilently(),'review');
  assert.equal(chat.hasVerifiedConsent(),false,'revoked or not-yet-accepted permission is never retained');
  assert.equal(restart.render(session.token).state,null,'unaccepted permission does not open a notice in foreground');
  await assert.rejects(restart.mod.requireVerifiedIosAgentConsent(),restart.mod.IosAgentConsentRequired);
  offline=true;
  assert.equal(await chat.verifySilently(),'unavailable');
  await assert.rejects(restart.mod.requireVerifiedIosAgentConsent(),e=>!(e instanceof restart.mod.IosAgentConsentRequired));
  offline=false;accepted=true;

  pending = new Promise(r=>{release=r;});
  const stale = chat.verifySilently();
  await new Promise(setImmediate);
  session={token:'scoped-other'};
  assert.equal(restart.render(session.token).accepted,false);
  release();
  assert.equal(await stale,'unavailable','session switch discards stale acknowledgement');
  pending=null;
  restart.unmount();
  assert.equal(writes,0);
  const src=read('app/simple-chat.tsx');
  const send=src.slice(src.indexOf('const sendText ='),src.indexOf('const handleSend ='));
  // Local-only review commands are allowed to consume their own command
  // text without Cloud permission. They all return before the normal pipeline.
  const boundary=send.indexOf('flushArchiveEditor();');
  assert.ok(boundary>0);
  const local=send.slice(0,boundary);
  const cloud=send.slice(boundary);
  assert.match(local,/isConnectionsCommand\(raw\)[\s\S]*?setConnectionScope\([^\n]+\);\s*return;/);
  assert.match(local,/isLocalKnowledgeCommand\(raw\)[\s\S]*?setLocalKnowledge\([^\n]+\);[\s\S]*?return;/);
  assert.match(local,/if \(noteReview\) \{[\s\S]*?setLocalNoteReview\([^\n]+\);[\s\S]*?return;/);
  assert.doesNotMatch(local, /run(?:Durable)?Completion\(|nextTurnGeneration\(/);
  const guard=cloud.indexOf('await ensureIosConsentForAction()');
  assert.ok(guard>=0);
  for (const risk of ["setInput('')", "setDraft(conversationId, '')", 'nextTurnGeneration(assistantId)', 'runCompletion(history']) {
    assert.ok(cloud.indexOf(risk)>guard, risk+' cannot precede Cloud consent');
  }

  // Execute the real sendText prefix with injected side effects up to the
  // normal dispatch boundary, not a separate reimplementation of its policy.
  const start=send.indexOf('async (raw: string, preserveComposer = false) => {');
  const end=send.indexOf('const currentMessages = messagesRef.current;');
  assert.ok(start>=0 && end>start);
  const prefix=ts.transpileModule('var executeSend = '+send.slice(start,end)+"return 'dispatch-ready'; };", {
    compilerOptions:{module:ts.ModuleKind.None,target:ts.ScriptTarget.ES2022},
  }).outputText;
  function sendFixture({permission=false, verified=false, replaceDraft=false, input='test cloud prompt'}={}) {
    const actions=[];
    const liveIosDraft={current:{input,conversationId:'chat-a',pendingImage:null,editingMessageId:null}};
    const ctx={
      Platform:{OS:'ios'},getActiveToken:()=>session.token,session,
      taskViewFocused:true,pdfShareLocked:{current:false},onboardingOpen:false,isIncognito:false,AppState:{currentState:'active'},
      pendingImage:null,editingMessageId:null,conversationId:'chat-a',liveIosDraft,sendingConversationRef:{current:null},
      isConnectionsCommand:value=>value==='/connections',isLocalKnowledgeCommand:value=>value==='/knowledge',localKnowledgeKindForCommand:()=>null,
      parseLocalNoteReview:value=>value==='/daily-notes 10'?{threshold:10}:null,parseVaultLookup:()=>null,isChatPdfRequest:()=>false,
      flushArchiveEditor:()=>actions.push('flush'),setError:()=>{},setSignInOpen:()=>assert.fail('synthetic user is signed in'),
      setInput:()=>actions.push('clear'),setDraft:async()=>actions.push('save-draft'),
      setConnectionScope:()=>actions.push('connections'),setLocalKnowledge:()=>actions.push('knowledge'),
      setLocalNoteReview:()=>actions.push('notes'),hasVerifiedConsent:()=>verified,
      ensureIosConsentForAction:async()=>{
        actions.push('consent');
        if (replaceDraft) liveIosDraft.current={...liveIosDraft.current,input:'replacement'};
        return permission;
      },
    };
    const execute=new Function(...Object.keys(ctx),prefix+'\nreturn executeSend;')(...Object.values(ctx));
    return { execute:()=>execute(input), actions };
  }
  for (const [opts,expected,actions] of [
    [{permission:false},undefined,['flush','consent']],
    [{permission:true,replaceDraft:true},undefined,['flush','consent']],
    [{permission:true},'dispatch-ready',['flush','consent']],
    [{verified:true},'dispatch-ready',['flush']],
    [{input:'/connections'},undefined,['connections']],
    [{input:'/knowledge'},undefined,['knowledge','clear','save-draft']],
    [{input:'/daily-notes 10'},undefined,['notes','clear','save-draft']],
  ]) {
    const harness=sendFixture(opts);
    assert.equal(await harness.execute(),expected);
    assert.deepEqual(harness.actions,actions);
  }
  assert.match(src,/if \(permission === 'review'\) setShowAiDisclaimer\(true\)/);
  assert.match(src,/if \(Platform\.OS === 'ios' && !hasVerifiedConsent\(\)\) \{\s*pendingTurnsRef\.current\.delete/);
  console.log('PASS iOS no-repeat: cold launch + immediate send, restored acceptance, foreground decline/revocation, Agent verification outage, stale account, and no consent writes.');
})().catch(error=>{console.error(error);process.exitCode=1;});
