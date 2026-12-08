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
const { shouldShowCompanionSlot, companionSlotPose } = dest;
const ready = { native: true, focused: true, active: true, blocked: false, keyboard: false, hidden: false };
assert.equal(shouldShowCompanionSlot(ready), true);
for (const [key, value] of [['native', false], ['focused', false], ['active', false],
  ['blocked', true], ['keyboard', true], ['hidden', true], ['hidden', null]]) {
  assert.equal(shouldShowCompanionSlot({ ...ready, [key]: value }), false, key);
}
assert.equal(companionSlotPose(false), 'idle');
assert.equal(companionSlotPose(true), 'working');
const slot = read(feature + 'companion-slot.tsx');
assert.match(slot, /pointerEvents="none"/);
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
for (const state of ['historyVisible', 'speechSettingsVisible', 'archivesVisible', 'createArchiveVisible', 'renameTarget']) {
  assert.ok(runtime.split('blocked={')[1].split('}')[0].includes(state), state);
}
if (!read('app/simple-chat.tsx').includes('<FloatingOwl')) {
  const simple = read('app/simple-chat.tsx');
  assert.equal(simple.split('<CompanionSlot').length, 2);
  const blocked = simple.split('<CompanionSlot')[1].split('busy=')[0];
  for (const gate of ['activeDocument', 'docFullView', 'accountOpen', 'accountDeletionOpen', 'settingsOpen', 'isKeyboardVisible', 'onboardingOpen', 'plannerOpen']) {
    assert.ok(blocked.includes(gate), gate);
  }
}
console.log('Companion slot: route, privacy/sheet, keyboard, app state, reduced motion and display-only contracts passed.');
