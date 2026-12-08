const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = filename => fs.readFileSync(path.join(__dirname, '..', filename), 'utf8');
const feature = 'features/mascot/';
function compile(filename) {
  const { outputText } = ts.transpileModule(read(feature + filename), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  const dest = {};
  new Function('exports', outputText)(dest);
  return dest;
}
const dest = compile('companion-slot-policy.ts');
const gesture = compile('companion-gesture.ts');
assert.equal(gesture.nextCompanionTapCount(0, 0, 100), 1);
assert.equal(gesture.nextCompanionTapCount(1, 100, 400), 2);
assert.equal(gesture.nextCompanionTapCount(2, 400, 700), 3);
assert.equal(gesture.nextCompanionTapCount(2, 400, 701), 1);
assert.ok(gesture.COMPANION_DOUBLE_DELAY_MS > gesture.COMPANION_TAP_WINDOW_MS);
assert.equal(gesture.companionKeyboardBlocks('simple-chat', true), false);
assert.equal(gesture.companionKeyboardBlocks('agent-cloud', true), true);
assert.equal(gesture.companionKeyboardBlocks('agent-cloud', false), false);
assert.equal(new Set(gesture.COMPANION_REACTIONS.map(entry => entry.pose)).size, 8);
assert.equal(gesture.nextCompanionReaction(8).pose, gesture.nextCompanionReaction(0).pose);
const { shouldShowCompanionSlot, companionSlotPose, companionTravel, companionOffsets, parseCompanionAnchor, companionDragAnchor } = dest;
const ready = { native: true, focused: true, active: true, blocked: false, keyboard: false, hidden: false };
assert.equal(shouldShowCompanionSlot(ready), true);
for (const [key, value] of [['native', false], ['focused', false], ['active', false],
  ['blocked', true], ['keyboard', true], ['hidden', true], ['hidden', null]]) {
  assert.equal(shouldShowCompanionSlot({ ...ready, [key]: value }), false, key);
}
assert.equal(companionSlotPose(false), 'idle');
assert.equal(companionSlotPose(true), 'working');
const slot = read(feature + 'companion-slot.tsx');
assert.match(slot, /pointerEvents="box-none" style=\{styles.overlay\}/);
assert.match(slot, /pointerEvents="none"/);
assert.match(slot, /onMoveShouldSetPanResponder/);
assert.match(slot, /SecureStore\.setItemAsync\(key, JSON\.stringify\(next\)\)/);
assert.match(slot, /!visible\) return null/);
assert.equal(companionTravel(60, 79), null);
const portrait = companionTravel(390, 500);
const folded = companionTravel(220, 280);
const saved = parseCompanionAnchor('{"x":0.25,"y":0.75}');
assert.equal(companionOffsets(saved, portrait).left, 89.5);
assert.equal(companionOffsets(saved, portrait).top, 323);
assert.equal(companionOffsets(saved, folded).left, 47);
assert.equal(companionOffsets(saved, folded).top, 158);
const bounded = companionDragAnchor(saved, folded, 1000, -1000);
assert.equal(bounded.x, 1);
assert.equal(bounded.y, 0);
assert.equal(parseCompanionAnchor('{"x":-4,"y":78}').x, 0);
assert.equal(parseCompanionAnchor('{"x":-4,"y":78}').y, 1);
assert.equal(parseCompanionAnchor('corrupt').x, .5);
assert.match(slot, /still=\{reduceMotion\}/);
assert.match(slot, /source=\{frame\.still\} autoplay=\{false\}/);
for (const { pose } of gesture.COMPANION_REACTIONS) {
  const asset = fs.readFileSync(path.join(__dirname, '..', feature, 'motion', pose + '.webp'));
  assert.equal(asset.toString('ascii', 8, 12), 'WEBP');
  assert.ok(asset.includes(Buffer.from('ANIM')), pose + ' uses an actual loop');
}
assert.doesNotMatch(slot, /requestPermissionsAsync|SpeechRecognitionModule/);
assert.match(slot, /if \(count === 3\) \{\s*resetTaps\(\);\s*playNextAnimation\(\);\s*return;/);
assert.match(slot, /const openSettings = \(\) => \{\s*resetTaps\(\);\s*if \(gestures && inputGate.current.visible && !inputGate.current.voiceListening\) onOpenSettings\?\.\(\);/);
assert.match(slot, /onLongPress=\{gestures && onOpenSettings \? openSettings : undefined\}/);
assert.match(slot, /actionName === 'settings'\) \{ openSettings\(\); return; \}/);
assert.match(slot, /const gestures = surface === 'simple-chat' && Platform\.OS === 'ios'/);
const runtime = read('features/agent/components/agent-chat-gateway-runtime.tsx');
assert.equal(runtime.split('<CompanionSlot').length, 2);
assert.match(runtime, /<\/CompanionSlot>\s*<PromptInput/);
assert.doesNotMatch(runtime, /onVoiceShortcut|companionVoiceEnabled/);
for (const state of ['historyVisible', 'speechSettingsVisible', 'archivesVisible', 'createArchiveVisible', 'renameTarget']) {
  assert.ok(runtime.split('blocked={')[1].split('}')[0].includes(state), state);
}
if (!read('app/simple-chat.tsx').includes('<FloatingOwl')) {
  const simple = read('app/simple-chat.tsx');
  assert.equal(simple.split('<CompanionSlot').length, 2);
  assert.match(simple, /<\/ScrollView>\s*<\/CompanionSlot>/);
  const blocked = simple.split('<CompanionSlot')[1].split('busy=')[0];
  assert.doesNotMatch(blocked, /isKeyboardVisible/);
  assert.match(simple, /companionVoiceEnabled && !imageSearchActive[\s\S]*composerVoiceRef\.current\?\.toggle/);
  assert.match(simple, /<VoiceInputButton\s+controlsRef=\{composerVoiceRef\}/);
  assert.match(simple, /onOpenSettings=\{Platform.OS === 'ios' \? \(\) => \{ Keyboard.dismiss\(\); setSettingsTarget\('companion'\);/);
  assert.match(simple, /startAtCompanion=\{settingsTarget === 'companion'\}/);
  const settings=read('components/simple-chat-settings.tsx');
  assert.match(settings, /startAtCompanion \? companionSection : null[\s\S]*?Theme Presets[\s\S]*?!startAtCompanion \? companionSection : null/);
  assert.match(simple, /setCompanionVoiceEnabled\(value === 'true'\)/);
  const mic = read('components/voice-input-button.tsx');
  assert.match(mic, /useImperativeHandle\(controlsRef, \(\) => \(\{ toggle: handlePress \}\)\)/);
  assert.equal(mic.split('requestPermissionsAsync').length, 2);
  for (const gate of ['activeDocument', 'docFullView', 'accountOpen', 'accountDeletionOpen', 'settingsOpen', 'onboardingOpen', 'plannerOpen']) {
    assert.ok(blocked.includes(gate), gate);
  }
}
console.log('Companion slot: route, privacy/sheet, keyboard, app state, reduce-motion, keyboard continuity, drag, voice opt-in and animation contracts passed.');
