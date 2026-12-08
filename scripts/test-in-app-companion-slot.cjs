const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = filename => fs.readFileSync(path.join(__dirname, '..', filename), 'utf8');
const feature = 'features/mascot/';
const { outputText } = ts.transpileModule(read(feature + 'companion-slot-policy.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
});
const dest = {};
new Function('exports', outputText)(dest);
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
for (const pose of ['idle', 'working']) {
  const asset = fs.readFileSync(path.join(__dirname, '..', feature, 'motion', pose + '.webp'));
  assert.equal(asset.toString('ascii', 8, 12), 'WEBP');
  assert.ok(asset.includes(Buffer.from('ANIM')), pose + ' uses an actual loop');
}
assert.doesNotMatch(slot, /start.*(Voice|Speech|Recording)|requestPermissionsAsync/);
const runtime = read('features/agent/components/agent-chat-gateway-runtime.tsx');
assert.equal(runtime.split('<CompanionSlot').length, 2);
assert.match(runtime, /<\/CompanionSlot>\s*<PromptInput/);
for (const state of ['historyVisible', 'speechSettingsVisible', 'archivesVisible', 'createArchiveVisible', 'renameTarget']) {
  assert.ok(runtime.split('blocked={')[1].split('}')[0].includes(state), state);
}
if (!read('app/simple-chat.tsx').includes('<FloatingOwl')) {
  const simple = read('app/simple-chat.tsx');
  assert.equal(simple.split('<CompanionSlot').length, 2);
  assert.match(simple, /<\/ScrollView>\s*<\/CompanionSlot>/);
  const blocked = simple.split('<CompanionSlot')[1].split('busy=')[0];
  for (const gate of ['activeDocument', 'docFullView', 'accountOpen', 'accountDeletionOpen', 'settingsOpen', 'isKeyboardVisible', 'onboardingOpen', 'plannerOpen']) {
    assert.ok(blocked.includes(gate), gate);
  }
}
console.log('Companion slot: route, privacy/sheet, keyboard, app state, reduced motion drag bounds, normalized persistence and touch contracts passed.');
