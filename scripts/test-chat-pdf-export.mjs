import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { test } from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url), ts=require('typescript');
const fromRoot=name=>new URL('../'+name,import.meta.url);
function moduleAt(name,deps={}) {
  const source=readFileSync(fromRoot(name),'utf8'),module={exports:{}};
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','module','exports',code)(key=>key in deps?deps[key]:require(key),module,module.exports);
  return module.exports;
}
const {chatPdfIntent,isChatPdfRequest}=moduleAt('features/chat/chat-pdf-intent.ts');
const assistant=(text,extra={})=>({id:'verified-answer',role:'assistant',text,...extra});
test('literal retrospective PDF requests convert the latest completed answer or explicit source, not a new prompt',()=>{
  for(const phrase of ['make a PDF','could you make me a pdf?','export this as a pdf','turn the last answer into a PDF','make it a PDF','/pdf']) {
    assert.equal(isChatPdfRequest(phrase),true,phrase);
    assert.deepEqual(chatPdfIntent(phrase,[assistant('## Sample\n\nPurchased pencils')],'verified-answer'),
      {kind:'export',title:'Sample',markdown:'## Sample\n\nPurchased pencils'});
  }
  const supplied='The exact pasted text.';
  assert.equal(chatPdfIntent('Make a PDF: '+supplied,[]).markdown,supplied);
  for(const phrase of ['Make me a PDF about Delhi','Explain what a PDF is','Schedule a task to make a PDF','Export to Word','How do I export this as a PDF?'])
    assert.equal(chatPdfIntent(phrase,[]),null,phrase);
  for(const last of [assistant('failed',{failed:true}),assistant('running',{streaming:true}),assistant('model waiting',{queued:true}),{role:'user',text:'Another request'}])
    assert.deepEqual(chatPdfIntent('make a PDF',[assistant('stale result'),last],'verified-answer'),{kind:'needsContent'});
  assert.deepEqual(chatPdfIntent('make a PDF',[]),{kind:'needsContent'});
  assert.deepEqual(chatPdfIntent('make a PDF',[assistant('Restored reply without verified live owner')]),{kind:'needsContent'});
  assert.deepEqual(chatPdfIntent('make a PDF',[assistant('A separate session reply')],'wrong-reply'),{kind:'needsContent'});
  assert.deepEqual(chatPdfIntent('make a PDF: '+('x'.repeat(120001)),[]),{kind:'tooLarge'});
});
function exporter({print,header='JVBERi0=',available=true,platform='android'}={}){
  const shares=[],deletes=[];
  const actions=moduleAt('lib/document-export.ts',{
    'react-native':{Platform:{OS:platform}},
    'expo-print':{printToFileAsync:print??(async()=>({uri:'file:///test.pdf'}))},
    'expo-sharing':{isAvailableAsync:async()=>available,shareAsync:async(...args)=>shares.push(args)},
    'expo-file-system/legacy':{getInfoAsync:async()=>({exists:true,size:42}),
      EncodingType:{Base64:'base64'},readAsStringAsync:async()=>header,deleteAsync:async(...args)=>deletes.push(args)},
  });
  return {...actions,shares,deletes};
}
test('native export refuses fake bytes and never shares after switching chat or account',async()=>{
  const bad=exporter({header:'bnVsbA=='});
  await assert.rejects(bad.shareChatPdf('Test','Content',()=>true),/pdf_invalid/);
  assert.equal(bad.shares.length,0);
  const web=exporter({platform:'web'});
  await assert.rejects(web.shareChatPdf('Test','Content',()=>true),/native_pdf_unavailable/);
  const noShare=exporter({available:false});
  await assert.rejects(noShare.shareChatPdf('Test','Content',()=>true),/pdf_sharing_unavailable/);
  let valid=true;
  const changed=exporter({print:async()=>{valid=false;return {uri:'file:///test.pdf'};}});
  assert.equal(await changed.shareChatPdf('Test','Content',()=>valid),'interrupted');
  assert.equal(changed.shares.length,0);
  assert.equal(changed.deletes.length,1);
  const x=exporter();
  assert.equal(await x.shareChatPdf('Test','Content',()=>true),'presented');
  assert.equal(x.shares[0][1].mimeType,'application/pdf');
});
test('chat export HTML keeps text/formatting and cannot fetch linked or embedded assets',()=>{
  const {renderChatPdfHtml}=exporter();
  const html=renderChatPdfHtml('PDF <Unsafe>','## Heading\n\n**Bold** ![Image label](https://remote.invalid/secret.png) [Link](https://remote.invalid/id)\n\n<script>alert(1)</script>');
  assert.match(html,/<h2>Heading<\/h2>/);
  assert.match(html,/<strong>Bold<\/strong>/);
  assert.match(html,/Image label Link/);
  assert.match(html,/&lt;script&gt;/);
  assert.doesNotMatch(html,/remote\.invalid|<img|<script|Crafted with Expert AI/);
});
test('actual PDF bytes from local Chromium print of the app template',
  {skip:!process.env.EXPERT_PDF_REFERENCE_CHROME},async()=>{
    const dir=mkdtempSync(join(tmpdir(),'expert-pdf-test-'));
    try {
      const doc=join(dir,'doc.html'), output=join(dir,'verified.pdf');
      const {renderChatPdfHtml}=exporter();
      writeFileSync(doc,renderChatPdfHtml('Test fixture','## Test PDF\n\n**Existing answer**\n\n| item | quantity |\n| --- | --- |\n| A | 1 |'));
      const chrome=spawnSync(process.env.EXPERT_PDF_REFERENCE_CHROME,
        ['--headless','--disable-gpu','--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run',
          '--host-resolver-rules=MAP * ~NOTFOUND','--user-data-dir='+join(dir,'chrome'),'--print-to-pdf='+output,pathToFileURL(doc).href],
        {windowsHide:true,timeout:30_000,encoding:'utf8'});
      assert.equal(chrome.status,0,chrome.stderr);
      const text=readFileSync(output);
      assert.equal(text.subarray(0,5).toString(),'%PDF-');
      assert.match(text.toString('latin1'),/%%EOF\s*$/);
      assert.ok(text.length>1000);
    } finally {try{rmSync(dir,{recursive:true,force:true,maxRetries:3});}catch{}}
});
test('Simple Chat invokes local PDF interception before consent/model preparation without yielding for ordinary sends',()=>{
  const screen=readFileSync(fromRoot('app/simple-chat.tsx'),'utf8');
  const start=screen.indexOf('const sendText = useCallback'), end=screen.indexOf('const handleSend = useCallback',start);
  const send=screen.slice(start,end), intercept=send.indexOf('isChatPdfRequest(text) && await maybeShareChatPdf(text)');
  assert.ok(intercept>=0);
  assert.ok(send.indexOf('buildHistoryForSend(')>intercept);
  assert.ok(!send.slice(0,intercept).includes('setDraft('));
});
