const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = path => fs.readFileSync(path, 'utf8');

const owl = read('features/agent/components/ios-agent-owl.tsx');
assert.match(owl, /SecureStore.getItemAsync\(COMPANION_VOICE_KEY\)/);
assert.match(owl, /focused && voiceEnabled && !blocked && settings === null/);
assert.match(owl, /composerVoice.nativeVoiceControlsRef.current\?\.toggle\(\)/);
assert.doesNotMatch(owl, /onSend|router\.|ExpoSpeechRecognitionModule/);

const input = read('features/workspace/components/prompt-input/index.tsx');
assert.match(input, /Platform.OS !== "ios" \|\| screenFocused/);
assert.match(input, /controlsRef=\{nativeVoiceControlsRef\}[\s\S]*onTranscript=\{handleNativeSpeechTranscript\}/);
assert.match(input, /!screenFocused \|\| !active \|\| active.key !== draftKey/);
assert.match(input, /getText\(draftKey\) !== active.last[\s\S]*iosSpeechDraft.current = null;[\s\S]*setText\(active.last\)/);
assert.doesNotMatch(input, /console\.(log|info|debug)\(/);
for (const file of [
  'app/(app)/agent-chat/index.tsx',
  'app/(app)/agent-chat/[sessionId].tsx',
  'features/agent/components/agent-chat-gateway-runtime.tsx',
]) {
  const route = read(file);
  assert.match(route, /const composerVoice = useIosAgentOwlComposerVoice\(\)/, file);
  assert.match(route, /<IosAgentOwl composerVoice=\{composerVoice\}/, file);
  assert.match(route, /<PromptInput[\s\S]*nativeVoiceControlsRef=\{composerVoice.nativeVoiceControlsRef\}/, file);
}
console.log('iOS Agent Owl uses focused native draft dictation across Cloud and paired chat');
