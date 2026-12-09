const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const read = path => fs.readFileSync(path, 'utf8');
const src = read('features/agent/components/agent-landing-owl-mark.tsx');
const transpiled = ts.transpileModule(src, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
}}).outputText;
const mod = {};
let drawn = false;
new Function('exports', 'require', transpiled)(mod, name => {
  switch (name) {
    case 'react': return { useContext: () => drawn };
    case 'react/jsx-runtime': return { jsx: (_type, props) => props };
    case 'react-native': return { Image: 'Image' };
    case '@/features/mascot/companion-slot': return { CompanionDrawnContext: {} };
    case '@/assets/images/expert-ai-owl-transparent.png': return 'original owl';
    default: throw new Error('Unexpected module ' + name);
  }
});
const style = { width: 112, height: 112 };
const fallback = mod.AgentLandingOwlMark({ style });
assert.equal(fallback.style, style, 'no companion means the same sizing and full opacity');
assert.equal(fallback.accessibilityLabel, 'Expert AI owl');
drawn = true;
const active = mod.AgentLandingOwlMark({ style });
assert.deepEqual(active.style, [style, { opacity: 0.5 }]);
assert.equal(active.accessible, false, 'do not announce the static owl over the interactive one');
drawn = false;
assert.equal(mod.AgentLandingOwlMark({ style }).style, style, 'restore original artwork when the companion is disabled or hidden');
const slot = read('features/mascot/companion-slot.tsx');
assert.match(slot, /const reportDrawn = Platform\.OS === 'ios' && props\.surface !== 'simple-chat'/);
assert.match(slot, /const companionDrawn = visible && !!travel && !!anchor;/);
assert.match(slot, /reportDrawn\?\.\(companionDrawn\);/);
assert.match(slot, /<CompanionDrawnContext.Provider value=\{companionDrawn\}>\{children\}/);
assert.match(read('features/agent/components/agent-chat-home.tsx'), /<AgentLandingOwlMark style=\{compact \? styles\.compactMark : styles\.heroMark\}/);
assert.match(read('app/(app)/agent-chat/index.tsx'), /<AgentLandingOwlMark style=\{styles\.heroMark\}/);
console.log('PASS Agent landing iOS: mute duplicate branding only while the placed owl is drawn; both layouts and static fallback retained.');
