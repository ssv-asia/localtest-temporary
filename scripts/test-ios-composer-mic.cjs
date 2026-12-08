const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const composer=fs.readFileSync('app/simple-chat.tsx','utf8');
const mic=fs.readFileSync('components/voice-input-button.tsx','utf8');
const attach=fs.readFileSync('components/image-attach-button.tsx','utf8');
// Find the primary composer mic by its existing composer tutorial anchor, not JSX prop order.
const source=ts.createSourceFile('app/simple-chat.tsx',composer,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const primary=[];
function collect(node) {
  if ((ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)) && node.tagName.getText(source)==='VoiceInputButton') {
    const props=node.attributes.properties.filter(ts.isJsxAttribute);
    if(props.some(p=>p.name.getText(source)==='onLayout' && p.initializer?.getText(source).includes("registerOnboardingChild('voice', 'composer'"))) primary.push(props);
  }
  ts.forEachChild(node,collect);
}
collect(source);
assert.equal(primary.length,1,'exactly one primary composer mic');
const layoutSize=primary[0].find(p=>p.name.getText(source)==='layoutSize');
assert.equal(layoutSize?.initializer?.getText(source),"{Platform.OS === 'ios' ? 40 : undefined}");
assert.match(mic,/mic-outline'\} size=\{22\}/);
assert.match(composer,/inputRow: \{\s+flexDirection: 'row',\s+alignItems: 'flex-end'/);
assert.match(composer,/sendButton: \{[\s\S]{1,120}height: 40/);
assert.match(attach,/height: 40, width: 40/);
assert.match(mic,/height: layoutSize, width: layoutSize,[^\n]+flexShrink: 0/);
assert.match(mic,/layoutSize = 32/);
assert.match(mic,/hitSlop=\{8\}/);
assert.match(mic,/ExpoSpeechRecognitionModule\.requestPermissionsAsync\(/);
assert.match(mic,/onTranscript\(transcript\)/);
console.log('PASS: iOS Simple Chat mic target matches Attach/Send without changing speech or other surfaces.');
