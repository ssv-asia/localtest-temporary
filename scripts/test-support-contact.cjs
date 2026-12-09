const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const screen = fs.readFileSync('app/simple-chat.tsx', 'utf8');
const webPanel = fs.readFileSync('components/web-account-panel.tsx', 'utf8');
for (const entry of ['ios-help-support', 'account-support', 'help-support']) {
  assert.ok(screen.includes('<SupportContact testID="' + entry + '"'), entry);
}
assert.ok(webPanel.includes('<SupportContact testID="web-account-support"'));
assert.ok(![screen, webPanel].some(content => content.includes('https://wa.me/')));

const code = fs.readFileSync('components/support-contact.tsx', 'utf8');
const exportsObj = {};
let status = '', url, copied, noMail = false, noClipboard = false;
const jsx = (type, props) => ({type, props});
const dependencies = {
  react: {useState: () => [status, (next) => { status = next; }]},
  'react/jsx-runtime': {jsx, jsxs: jsx},
  'react-native': {
    Linking: { openURL: async (value) => {
      url = value;
      if (noMail) throw new Error('No email handler');
    }},
    Pressable: 'Pressable', StyleSheet: {create: (styles) => styles}, Text: 'Text', View: 'View',
  },
  'expo-clipboard': {setStringAsync: async (value) => { copied = value; return !noClipboard; }},
};
vm.runInNewContext(ts.transpileModule(code, {
  compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX},
}).outputText, {exports: exportsObj, require: (name) => dependencies[name]});
function find(node, testID) {
  if (!node?.props) return null;
  if (node.props.testID === testID) return node.props;
  return [node.props.children].flat().map(child => find(child, testID)).find(Boolean) || null;
}
const render = () => exportsObj.SupportContact({testID: 'support'});
(async () => {
  const mail = find(render(), 'support-email');
  const copy = find(render(), 'support-copy');
  assert.equal(mail.accessibilityRole, 'link');
  assert.equal(copy.accessibilityRole, 'button');
  await mail.onPress();
  assert.equal(url, 'mailto:mail@ssv.asia?subject=Expert%20AI%20Support');
  noMail = true;
  await mail.onPress();
  assert.match(status, /Could not open an email app/);
  await copy.onPress();
  assert.equal(copied, 'mail@ssv.asia');
  assert.equal(status, 'Email address copied.');
  noClipboard = true;
  await copy.onPress();
  assert.match(status, /select the email address instead/);
  console.log('PASS support entries: compose, no-mail fallback, copy feedback, no WhatsApp/account data');
})().catch(error => { console.error(error); process.exitCode = 1; });
