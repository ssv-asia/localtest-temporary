const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const read = file => fs.readFileSync(file, 'utf8');
function load(file, modules = {}) {
  const exports = {};
  const js = ts.transpileModule(read(file), {compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX}}).outputText;
  vm.runInNewContext(js, { exports, require: name => {
    if (!(name in modules)) throw new Error('Unexpected dependency: ' + name);
    return modules[name];
  }});
  return exports;
}
const url = load('features/chat/google-web-search.ts');
assert.equal(url.googleWebSearchUrl('  Amritsar & café #1  '), 'https://www.google.com/search?q=Amritsar%20%26%20caf%C3%A9%20%231');
for (const value of ['', '   ', 'line\nbreak', '\u0000', 'a'.repeat(161), '\ud800'])
  assert.equal(url.googleWebSearchUrl(value), null);
const screen = read('app/simple-chat.tsx');
assert.match(screen, /searchReady = hydratedLastConversation && !waitingForNotificationChat/);
assert.match(screen, /canSearchGoogle = searchReady && messages\.length === 0 && !currentConversationBusy\s*&& !currentConversationStreaming && !currentConversationDurableJobActive/);
assert.match(screen, /webSearchOpen = canSearchGoogle && !onboardingOpen && webSearchConversationId === conversationId/);
assert.match(screen, /if \(canSearchGoogle\) \{\s*Keyboard\.dismiss\(\);\s*setWebSearchConversationId\(conversationId\);\s*\} else setInChatSearchOpen/);
assert.match(screen, /inChatSearchOpen && !canSearchGoogle/);
assert.match(screen, /placeholder="Search this chat"/);
const statuses = [];
let seenInitialQuery;
let rawQuery = '';
let closeCount = 0;
let resolveOpen;
let failOpen = false;
let stateNumber = 0;
const jsx = (type, props) => ({type, props});
const { GoogleWebSearchSheet } = load('features/chat/google-web-search-sheet.tsx', {
  react: {
    useRef: value => ({current: value}),
    useState: value => {
      if (stateNumber++ % 2 === 0) { seenInitialQuery = value; return [rawQuery, () => {}]; }
      return [value, () => {}];
    },
  },
  'react/jsx-runtime': {jsx, jsxs: jsx},
  './google-web-search': url,
  'react-native': {
    Alert: {alert: label => statuses.push(label)},
    Keyboard: {dismiss: () => statuses.push('dismissed')},
    Linking: {openURL: value => {
      statuses.push(value);
      if (failOpen) return Promise.reject(new Error('unavailable'));
      return new Promise(resolve => { resolveOpen = resolve; });
    }},
    Platform: {OS: 'ios'},
    StyleSheet: {create: value => value, hairlineWidth: 1},
    ...Object.fromEntries(['Modal','KeyboardAvoidingView','Pressable','Text','TextInput','View'].map(key => [key,key])),
  },
});
function render() { return GoogleWebSearchSheet({colors:{},onClose:() => { closeCount++; }}); }
function node(root, id) {
  if (!root || typeof root !== 'object') return null;
  if (root.props.testID === id) return root;
  return [].concat(root.props.children ?? []).map(child => node(child,id)).find(Boolean);
}
async function main() {
  const blank = render();
  assert.equal(seenInitialQuery, '');
  assert.deepEqual(statuses, []);
  assert.equal(node(blank,'google-web-search-submit').props.disabled,true);
  rawQuery = 'design & café';
  const filled = render();
  const submit = node(filled,'google-web-search-submit').props.onPress;
  assert.equal(statuses.length,0);
  submit(); submit();
  assert.deepEqual(statuses,['dismissed','https://www.google.com/search?q=design%20%26%20caf%C3%A9']);
  assert.equal(closeCount,0);
  resolveOpen();
  await new Promise(setImmediate);
  assert.equal(closeCount,1);
  failOpen = true;
  node(render(),'google-web-search-query').props.onSubmitEditing();
  await new Promise(setImmediate);
  assert.equal(closeCount,1);
  assert.equal(statuses.at(-1),'Unable to open Google');
  console.log('PASS Simple Chat contextual search, blank dedicated input, explicit Google handoff, duplicate guard and retry.');
}
main().catch(error => {console.error(error);process.exitCode=1;});
