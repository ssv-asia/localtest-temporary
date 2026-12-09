const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const frame = fs.readFileSync('features/auth/account-sheet-frame.tsx', 'utf8');
const exportsObj = {};
vm.runInNewContext(ts.transpileModule(frame, {compilerOptions: {
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
}}).outputText, {exports: exportsObj, require: () => ({StyleSheet: {create: x => x}})});
const { isAccountHandleDrag: capture, shouldDismissAccountDrag: dismiss } = exportsObj;
assert.equal(capture(0, 0), false);
assert.equal(capture(1, -60), false);
assert.equal(capture(40, 20), false);
assert.equal(capture(5, 16), true);
assert.equal(dismiss(2, 42, 0.2), false);
assert.equal(dismiss(4, 38, 0.9), true);
assert.equal(dismiss(5, 80, 0.1), true);
assert.equal(dismiss(100, 80, 0.9), false);
assert.match(frame, /testID="ios-account-drag-handle" \{\.\.\.grab\.panHandlers\}/);
assert.match(frame, /testID="ios-account-close"[\s\S]+onPress=\{onClose\}/);
const screen = fs.readFileSync('app/simple-chat.tsx', 'utf8');
const sheet = screen.slice(screen.indexOf('{/* Account sheet */}'), screen.indexOf('{/* Admin console'));
assert.match(sheet, /<AccountSheetFrame visible=\{accountOpen\} onClose=\{closeAccountSheet\}/);
assert.match(sheet, /Plan access through[\s\S]+iosLegacyTotal > 0[\s\S]+<AppleSubscriptions/);
assert.match(sheet, /Platform\.OS !== 'ios' && visibleAccountInfo \? \([\s\S]+Plan renews\/expires/);
const iap = fs.readFileSync('features/billing/apple-subscriptions.tsx', 'utf8');
assert.match(iap, /Restore App Store purchases/);
console.log('PASS iOS account: handle-only tap/swipe dismissal and one balance summary, with purchase controls retained.');
