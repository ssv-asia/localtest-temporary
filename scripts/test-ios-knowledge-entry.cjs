const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const panel = source('components/side-panel.tsx');
const chat = source('app/simple-chat.tsx');

const headerStart = panel.indexOf('<View style={{ flex: 1, flexDirection:');
const headerEnd = panel.indexOf('<Pressable onPress={onClose}', headerStart);
assert.ok(headerStart > -1 && headerEnd > headerStart);
const header = panel.slice(headerStart, headerEnd).trim();
const code = ts.transpileModule('function header() { return (' + header + ') }', {
  compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 },
}).outputText;
const React = { createElement: (type, props, ...children) => ({ type, props, children }) };
const render = new Function('React', 'Platform', 'View', 'Text', 'Pressable', 'Ionicons', 'Fonts', 'colors', 'onManageLocalKnowledge', code + '\nreturn header()');
const walk = node => [node, ...(node?.children || []).flatMap(walk)];
const renderHeader = (os, open) => walk(render(React, { OS: os }, 'view', 'text', 'button', 'icon', {}, {}, open));
let tapped = 0;
const controls = renderHeader('ios', () => tapped++).filter(node => node?.type === 'button');
assert.equal(controls.length, 1);
assert.equal(controls[0].props.accessibilityLabel, 'Manage Items on This Device');
assert.equal(controls[0].props.style({ pressed: false }).height, 44);
assert.equal(controls[0].children[0].props.name, 'information-circle-outline');
controls[0].props.onPress();
assert.equal(tapped, 1);
assert.equal(renderHeader('android', () => {}).filter(node => node?.type === 'button').length, 0);

const start = chat.indexOf('const openLocalKnowledgeFromPanel');
const end = chat.indexOf('const [localNoteReview', start);
const open = chat.slice(start, end);
assert.match(open, /isLocked \|\| onboardingOpen \|\| isIncognito/);
assert.match(open, /getActiveToken\(session\)/);
assert.match(open, /activeToken !== token/);
assert.match(open, /protectedConversationId: conversationId/);
assert.doesNotMatch(open, /setInput|setDraft|sendText|fetch\(/);
assert.match(chat, /onManageLocalKnowledge=\{openLocalKnowledgeFromPanel\}/);
assert.match(chat, /onReviewDailyNotes=\{\(\) => setLocalKnowledge\(scope => scope \? \{ \.\.\.scope, reviewingDailyNotes: true \} : null\)\}/);
assert.match(chat, /reviewDailyNotesContent=\{localKnowledge\.reviewingDailyNotes\s+\? <LocalNoteReviewSheet embedded request=\{\{ token: localKnowledge.token, threshold: 100 \}\}/);
assert.match(chat, /onClose=\{backToLocalKnowledge\}/);
assert.match(chat, /<LocalNoteReviewSheet request=\{localNoteReview\}/);
console.log('iOS Your Knowledge icon and embedded Daily Note review passed');
