const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');

(async () => {
  let files = new Map();
  const doc = 'file:///app-container/Documents/';
  const fileSystem = {
    documentDirectory: doc,
    async getInfoAsync(path) { return { exists: files.has(path) }; },
    async readAsStringAsync(path) { return files.get(path); },
    async writeAsStringAsync(path, value) { files.set(path, value); },
  };
  const exports = {};
  const source = fs.readFileSync('features/onboarding/ios-onboarding-completion.ts', 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require(name) {
    assert.equal(name, 'expo-file-system/legacy', 'onboarding must not read durable Keychain state');
    return fileSystem;
  } });
  const { hasCompletedIosOnboarding, markIosOnboardingCompleted } = exports;
  assert.equal(await hasCompletedIosOnboarding(), false, 'new app container shows onboarding');
  await markIosOnboardingCompleted();
  assert.equal(await hasCompletedIosOnboarding(), true, 'next launch/upgrade/offload with same files skips onboarding');
  files = new Map();
  assert.equal(await hasCompletedIosOnboarding(), false, 'delete + plain reinstall no longer inherits completion');
  const chat = fs.readFileSync('app/simple-chat.tsx', 'utf8');
  const start = chat.indexOf('if (!sessionResolved) return;');
  const effect = chat.slice(start, chat.indexOf('const dismissOnboarding', start));
  const ios = effect.slice(effect.indexOf("if (Platform.OS === 'ios')"), effect.indexOf('// Android and web'));
  assert.match(ios, /setOnboardingOpen\(!onboardingSeen\)/);
  assert.doesNotMatch(ios, /if \(session\)|session\?/);
  assert.match(effect, /setOnboardingOpen\(!session\)/);
  assert.doesNotMatch(chat, /ios_onboarding_seen_v1/, 'legacy Keychain marker must not affect first-run status');
  console.log('PASS iOS first-run onboarding: fresh/deleted container opens with or without restored session; completion survives ordinary launches and same-container updates.');
})().catch(error => { console.error(error); process.exitCode = 1; });
