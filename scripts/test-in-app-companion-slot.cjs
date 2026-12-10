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
const { shouldShowCompanionSlot, companionSlotPose, companionTravel, companionSpriteSize, companionOffsets, parseCompanionAnchor, companionDragAnchor } = dest;
assert.equal(dest.parseIosOwlSize(null), 'Medium');
assert.equal(dest.parseIosOwlSize('unknown'), 'Medium');
assert.equal(dest.parseIosOwlSize('Small'), 'Small');
assert.equal(dest.parseIosOwlSize('Large'), 'Large');
assert.equal(dest.companionStatus(false, false), 'Ready');
assert.equal(dest.companionStatus(true, false), 'Thinking');
assert.equal(dest.companionStatus(true, true), 'Listening');
for (const [pref, size] of Object.entries(dest.IOS_OWL_SIZES)) {
  assert.equal(companionSpriteSize('simple-chat', 390, 500, pref), size);
  assert.equal(companionSpriteSize('agent-cloud', 390, 500, pref), size);
}
assert.equal(companionSpriteSize('simple-chat', 390, 100, 'Large'), 68);
assert.equal(companionSpriteSize('simple-chat', 390, 80, 'Large'), 48);
const ready = { native: true, focused: true, active: true, blocked: false, keyboard: false, hidden: false };
assert.equal(shouldShowCompanionSlot(ready), true);
for (const [key, value] of [['native', false], ['focused', false], ['active', false],
  ['blocked', true], ['keyboard', true], ['hidden', true], ['hidden', null]]) {
  assert.equal(shouldShowCompanionSlot({ ...ready, [key]: value }), false, key);
}
assert.equal(companionSlotPose(false), 'idle');
assert.equal(companionSlotPose(true, false), 'working');
assert.equal(companionSlotPose(false, true), 'loading');
assert.equal(companionSlotPose(true, true), 'loading'); // Listening wins over stale busy state.
const slot = read(feature + 'companion-slot.tsx');
assert.equal(companionSlotPose(true, false, true), 'thinking');
assert.equal(companionSlotPose(false, false, true), 'idle');
assert.equal(companionSlotPose(true, true, true), 'loading');
assert.match(slot, /companionSlotPose\(busy, voiceListening, iosAgent\)/);
assert.match(slot, /const iosAgent = Platform\.OS === 'ios' && surface !== 'simple-chat'/);
assert.match(slot, /if \(!iosAgent \|\| !companionDrawn \|\| !busy \|\| voiceListening \|\| reduceMotion\) return/);
assert.match(slot, /useNativeDriver: true, isInteraction: false/);
assert.match(slot, /loop\.start\(\);[\s\S]*?loop\.stop\(\); thinkingOffset\.setValue\(0\)/);
assert.match(slot, /<Animated\.View style=\{iosAgent \? \{ transform: \[\{ translateY: thinkingOffset \}\] \}/);
assert.match(slot, /pointerEvents=\{interactionBlocked \? 'none' : 'box-none'\} style=\{styles.overlay\}/);
assert.match(slot, /accessibilityElementsHidden=\{interactionBlocked\}/);
assert.match(slot, /const canInteract = visible && !interactionBlocked/);
assert.match(slot, /if \(!visible\) setBounds\(/);
assert.match(slot, /if \(interactionBlocked\) return;[\s\S]*?SecureStore\.getItemAsync\(COMPANION_ENABLED_KEY\)/);
assert.match(slot, /pointerEvents="none"/);
assert.match(slot, /onMoveShouldSetPanResponder/);
assert.match(slot, /SecureStore\.setItemAsync\(key, JSON\.stringify\(next\)\)/);
assert.match(slot, /!visible\) return null/);
assert.equal(companionTravel(60, 79), null);
assert.equal(companionSpriteSize('simple-chat', 390, 500), 68);
assert.equal(companionSpriteSize('simple-chat', 390, 80), 48);
assert.equal(companionSpriteSize('agent-cloud', 390, 500), 48);
assert.deepEqual(companionTravel(390, 80, companionSpriteSize('simple-chat', 390, 80)), { x: 326, y: 0 });
assert.deepEqual(companionTravel(390, 100, companionSpriteSize('simple-chat', 390, 100)), { x: 306, y: 0 });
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
assert.match(slot, /source=\{fallback\} autoplay=\{false\}/);
assert.doesNotMatch(slot, /<CompanionFrame key=/);
assert.match(slot, /frames\[displayed\?\.pose \?\? pose\]\.still/);
assert.match(slot, /latest\.current === request\) setDisplayed\(request\)/);
assert.match(slot, /source=\{still \? frames\[pose\]\.still : frames\[pose\]\.motion\}[\s\S]*?autoplay=\{!still\}/);
for (const { pose } of gesture.COMPANION_REACTIONS) {
  const asset = fs.readFileSync(path.join(__dirname, '..', feature, 'motion', pose + '.webp'));
  assert.equal(asset.toString('ascii', 8, 12), 'WEBP');
  assert.ok(asset.includes(Buffer.from('ANIM')), pose + ' uses an actual loop');
}

const isolatedFrame = slot.slice(slot.indexOf('function CompanionFrame('), slot.indexOf('const styles =')) + '\nthis.render = CompanionFrame;';
const spriteHooks = {};
const spriteFrames = Object.fromEntries(gesture.COMPANION_REACTIONS.map(({pose}) => [pose,{ motion: pose + ':motion', still: pose + ':still' }]));
const context = {
  React:{createElement:(name,props,...children)=>({name,props,children})},
  View:'View', Image:'Image', StyleSheet:{absoluteFill:{}}, frames:spriteFrames,
  useRef: initial=>spriteHooks.ref ??= {current:initial},
  useMemo:(fn, deps)=>{
    const key=deps.join('/');
    if(spriteHooks.key!==key){spriteHooks.key=key;spriteHooks.memo=fn();}
    return spriteHooks.memo;
  },
  useState: initial=>[Object.hasOwn(spriteHooks,'state') ? spriteHooks.state : initial,(next)=>{spriteHooks.state=next;}],
};
require('node:vm').runInNewContext(ts.transpileModule(isolatedFrame,{compilerOptions:{jsx:ts.JsxEmit.React}}).outputText,context);
const render = (pose, still=false, size=68) => context.render({pose,still,size,frameKey:pose+':'+still}).children.map(node=>node.props);
let [back, front]=render('idle');
assert.equal(back.style[1].opacity,1); // Cold launch renders a paintable Idle still.
front.onDisplay();
const staleFlight=render('loading')[1];
[back,front]=render('idle', false, 48); // Permission/voice cancellation + keyboard resizing.
staleFlight.onDisplay();
assert.equal(render('idle', false, 48)[0].style[1].opacity,1);
const flight=render('loading')[1];
front.onDisplay();
assert.equal(render('loading')[0].style[1].opacity,1);
flight.onDisplay();
[back,front]=render('loading',true);
assert.equal(back.source,'loading:still');
assert.equal(back.style[1].opacity,1);
assert.equal(front.source,'loading:still');
assert.equal(front.autoplay,false);
front.onDisplay();
assert.equal(render('loading',true)[1].style[1].opacity,1);

assert.doesNotMatch(slot, /requestPermissionsAsync|SpeechRecognitionModule/);
assert.match(slot, /if \(count === 3\) \{\s*resetTaps\(\);\s*playNextAnimation\(\);\s*return;/);
assert.match(slot, /const openSettings = \(\) => \{\s*resetTaps\(\);\s*if \(gestures && inputGate.current.visible && !inputGate.current.voiceListening\) onOpenSettings\?\.\(\);/);
assert.match(slot, /onLongPress=\{gestures && onOpenSettings \? openSettings : undefined\}/);
assert.match(slot, /actionName === 'settings'\) \{ openSettings\(\); return; \}/);
assert.match(slot, /const gestures = Platform\.OS === 'ios' && \(surface === 'simple-chat' \|\| !!onOpenSettings\)/);
assert.equal(gesture.companionKeyboardBlocks('agent-cloud', true, true), false);
assert.equal(gesture.companionKeyboardBlocks('agent-computer', true, true), false);
const cloudRuntime = read('features/agent/components/agent-chat-gateway-runtime.tsx');
const agentRoutes = [cloudRuntime, read('app/(app)/agent-chat/index.tsx'), read('app/(app)/agent-chat/[sessionId].tsx')];
for (const [index, runtime] of agentRoutes.entries()) {
  assert.equal(runtime.split('<IosAgentOwl').length, 2);
  assert.ok(runtime.indexOf('</IosAgentOwl>') > 0 && runtime.indexOf('<PromptInput') > runtime.indexOf('</IosAgentOwl>'),
    'composer must be outside the draggable Owl overlay');
  assert.match(runtime, /useAgentComposerLayout\(\)/);
  assert.match(runtime, /<Animated\.View\s*\{\.\.\.rootProps\}/);
  assert.match(runtime, /<AgentKeyboardBackground>/);
  if (index !== 1) assert.match(runtime, /<MessageList dismissKeyboardOnBackgroundTap/);
}
const agentComposer = read('hooks/use-agent-keyboard-padding.ts');
assert.match(agentComposer, /useIosComposerInset\(insets.bottom, focused\)/);
assert.match(agentComposer, /useAgentKeyboardPadding\(false\)/);
const agentBg = read('features/agent/components/agent-keyboard-background.tsx');
assert.match(agentBg, /onPress=\{Keyboard.dismiss\}/);
const agentList = read('features/agent/components/message-list/index.tsx');
assert.match(agentList, /keyboardShouldPersistTaps=\{Platform.OS === 'ios' && dismissKeyboardOnBackgroundTap \? 'never' : 'handled'\}/);
const cloudOwlBlock = cloudRuntime.split('<IosAgentOwl')[1].split('blocked={')[1].split('}')[0];
assert.doesNotMatch(cloudOwlBlock, /needsIosDisclosure/);
for (const state of ['historyVisible', 'speechSettingsVisible', 'archivesVisible', 'createArchiveVisible', 'renameTarget', 'agentConsentVisible']) {
  assert.ok(cloudOwlBlock.includes(state), state);
}
const native = { Platform:{OS:'ios'}, Keyboard:{ dismiss:() => { keyboardDismissed++; }} };
let keyboardDismissed = 0;
let settingsState = null;
let settingsClosing = false;
let stateIndex = 0;
let enabled = false;
let focused = true;
let toggles = 0;
const composerVoice = { nativeVoiceControlsRef: {current:{toggle: () => { toggles++; }}}, voiceListening:true };
const stubs = {
  'react': {
    useState: () => {
      switch (stateIndex++) {
        case 0: return [settingsState, next => { settingsState = next; }];
        case 1: return [settingsClosing, next => { settingsClosing = next; }];
        default: return [enabled, () => {}];
      }
    },
    useEffect: () => {},
    createElement: (name, props, ...children) => ({ name, props, children }),
    Fragment: 'Fragment',
  },
  'react-native': native,
  '@react-navigation/native': { useIsFocused: () => focused },
  'expo-secure-store': {},
  '@/features/mascot/companion-gesture': {},
  '@/components/simple-chat-settings': {SimpleChatSettings: 'Settings'},
  '@/features/mascot/companion-slot': {CompanionSlot: 'Owl'},
};
const testSrc = read('features/agent/components/ios-agent-owl.tsx').replace(
  "import { useEffect, useRef, useState, type ReactNode }", "import React, { useEffect, useRef, useState, type ReactNode }");
const compiledOwl = ts.transpileModule(testSrc, {compilerOptions:{jsx:ts.JsxEmit.React, module:ts.ModuleKind.CommonJS, esModuleInterop:true}}).outputText;
const owlExport = {};
new Function('exports', 'require', compiledOwl)(owlExport, n => stubs[n]);
const renderAgentOwl = (surface='agent-cloud', blocked=false) => {
  stateIndex = 0;
  return owlExport.IosAgentOwl({ surface, blocked, busy:false, foregroundColor:'black', children:'content', composerVoice });
};
const [owlClosed, noSettings] = renderAgentOwl().children;
assert.equal(noSettings, null);
assert.equal(owlClosed.props.blocked, false);
assert.equal(owlClosed.props.onVoiceShortcut, undefined);
enabled = true;
const withDictation = renderAgentOwl().children[0];
assert.equal(withDictation.props.voiceListening, true);
withDictation.props.onVoiceShortcut();
assert.equal(toggles, 1);
assert.equal(renderAgentOwl('agent-cloud', true).children[0].props.onVoiceShortcut, undefined);
focused = false;
assert.equal(renderAgentOwl().children[0].props.onVoiceShortcut, undefined);
assert.equal(renderAgentOwl().children[0].props.voiceListening, false);
focused = true;
owlClosed.props.onOpenSettings();
assert.equal(keyboardDismissed, 1);
const [owlHidden, owlSettings] = renderAgentOwl().children;
assert.equal(owlHidden.props.blocked, false, 'owl stays mounted behind native sheet');
assert.equal(owlHidden.props.interactionBlocked, true);
assert.equal(owlHidden.props.onVoiceShortcut, undefined);
assert.equal(owlSettings.props.startAtCompanion, true);
owlSettings.props.onClose();
const [duringClose, dismissingOwlSettings] = renderAgentOwl().children;
assert.equal(dismissingOwlSettings.props.visible, false);
assert.equal(dismissingOwlSettings.props.startAtCompanion, true, 'close must never swap to general settings');
assert.equal(duringClose.props.interactionBlocked, true, 'wait for native dismissal to unlock interaction');
assert.equal(duringClose.props.blocked, false, 'keep the owl mounted throughout the fade');
dismissingOwlSettings.props.onDismiss();
const [afterClose, dismissed] = renderAgentOwl().children;
assert.equal(dismissed, null);
assert.equal(afterClose.props.interactionBlocked, false);
afterClose.props.onOpenSettings();
renderAgentOwl().children[1].props.onOpenGeneral();
assert.equal(renderAgentOwl().children[1].props.startAtCompanion, false, 'explicit navigation still opens general settings');
assert.equal(renderAgentOwl().children[1].props.visible, true, 'navigation is within one modal');
renderAgentOwl().children[1].props.onClose();
assert.equal(renderAgentOwl().children[1].props.startAtCompanion, false);
renderAgentOwl().children[1].props.onDismiss();
assert.equal(renderAgentOwl('agent-computer').children[1], null);
native.Platform.OS = 'android';
assert.equal(renderAgentOwl().name, 'Owl'); // Keep Android's existing Cloud Owl.
assert.deepEqual(renderAgentOwl('agent-computer').children, ['content']);

if (!read('app/simple-chat.tsx').includes('<FloatingOwl')) {
  const simple = read('app/simple-chat.tsx');
  assert.equal(simple.split('<CompanionSlot').length, 2);
  assert.match(simple, /<\/ScrollView>\s*<\/CompanionSlot>/);
  const blocked = simple.split('<CompanionSlot')[1].split('busy=')[0];
  assert.doesNotMatch(blocked, /isKeyboardVisible/);
  assert.match(simple, /companionVoiceEnabled && !imageSearchActive[\s\S]*composerVoiceRef\.current\?\.toggle/);
  assert.match(simple, /<VoiceInputButton\s+controlsRef=\{composerVoiceRef\}/);
  assert.match(simple, /onOpenSettings=\{Platform.OS === 'ios' \? \(\) => \{ Keyboard.dismiss\(\); setSettingsTarget\('companion'\);/);
  assert.match(simple, /visible=\{settingsOpen && !settingsClosing\}[\s\S]*?startAtCompanion=\{settingsTarget === 'companion'\}/);
  assert.match(simple, /onClose=\{closeSettings\}[\s\S]*?onDismiss=\{finishSettingsDismissal\}/);
  assert.match(simple, /if \(Platform\.OS === 'ios'\) setSettingsClosing\(true\);\s*else setSettingsTarget\(null\);/);
  assert.match(simple, /finishSettingsDismissal = useCallback\(\(\) => \{\s*setSettingsTarget\(null\);\s*setSettingsClosing\(false\);/);
  assert.match(simple, /interactionBlocked=\{Platform\.OS === 'ios' && settingsOpen\}/);
  const settings=read('components/simple-chat-settings.tsx');
  assert.match(simple, /onOpenGeneral=\{\(\) => setSettingsTarget\('general'\)\}/);
  assert.match(settings, /onRequestClose=\{onClose\} onDismiss=\{onDismiss\}/);
  assert.match(settings, /startAtCompanion \? 'Owl Settings' : 'Settings'/);
  assert.match(settings, /!startAtCompanion && onReplayOnboarding/);
  assert.match(settings, /startAtCompanion \? <>\s*\{companionSection\}[\s\S]*?testID="owl-open-chat-settings"[\s\S]*?onPress=\{onOpenGeneral\}[\s\S]*?<>\s*\{\/\* Theme Presets/);
  assert.match(settings, /SecureStore\.setItemAsync\(IOS_OWL_SIZE_KEY, size\)/);
  assert.match(slot, /SecureStore\.getItemAsync\(IOS_OWL_SIZE_KEY\)/);
  assert.match(slot, /testID="owl-status"[\s\S]*?>\{status\}<\/Text>/);
  assert.match(simple, /setCompanionVoiceEnabled\(value === 'true'\)/);
  const mic = read('components/voice-input-button.tsx');
  assert.match(mic, /useImperativeHandle\(controlsRef, \(\) => \(\{ toggle: handlePress \}\)\)/);
  assert.equal(mic.split('requestPermissionsAsync').length, 2);
  for (const gate of ['activeDocument', 'docFullView', 'accountOpen', 'accountDeletionOpen', 'settingsOpen', 'onboardingOpen', 'plannerOpen']) {
    assert.ok(blocked.includes(gate), gate);
  }
}
console.log('Companion slot: route, privacy/sheet, keyboard, app state, reduce-motion, keyboard continuity, drag, voice opt-in and animation contracts passed.');
