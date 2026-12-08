const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const read = path => fs.readFileSync(path, 'utf8');
function fixture(os, saved) {
  const calls = [];
  const exports = {};
  const modules = {
    'react-native': { Platform: { OS: os } },
    'expo-secure-store': {
      getItemAsync: async () => { calls.push('read'); return saved; },
      setItemAsync: async (_, value) => { calls.push('write'); saved = value; },
    },
    'expo-local-authentication': {
      hasHardwareAsync: async () => { calls.push('hardware'); return true; },
      isEnrolledAsync: async () => { calls.push('enrollment'); return true; },
      authenticateAsync: async () => { calls.push('prompt'); return {success:true}; },
    },
  };
  vm.runInNewContext(ts.transpileModule(read('lib/app-lock.ts'), {compilerOptions:{ module:ts.ModuleKind.CommonJS }}).outputText,
    {exports, require: name => { assert.ok(Object.hasOwn(modules,name)); return modules[name]; }});
  return {...exports, calls, stored: () => saved};
}
(async () => {
  for (const saved of ['all','incognito','off',null]) {
    const f = fixture('ios', saved);
    assert.equal(f.APP_LOCK_AVAILABLE, false);
    assert.equal(await f.getAppLockMode(), 'off');
    await f.setAppLockMode('all');
    await f.setAppLockMode('off');
    assert.equal(await f.getAppLockMode(), 'off');
    assert.equal(await f.canUseBiometricLock(), false);
    assert.equal(await f.authenticate(), false);
    assert.deepEqual(f.calls, []);
    assert.equal(f.stored(), saved, 'Retain dormant saved preference for future releases');
  }
  const f = fixture('android', 'incognito');
  assert.equal(f.APP_LOCK_AVAILABLE,true);
  assert.equal(await f.getAppLockMode(),'incognito');
  assert.equal(await f.canUseBiometricLock(),true);
  assert.equal(await f.authenticate(),true);
  await f.setAppLockMode('all');
  assert.equal(f.stored(),'all');
  assert.deepEqual(f.calls,['read','hardware','enrollment','prompt','write']);
  const settings = read('components/simple-chat-settings.tsx');
  const chat = read('app/simple-chat.tsx');
  assert.match(settings,/if \(APP_LOCK_AVAILABLE\) loadAppLock\(\)/);
  assert.match(settings,/\{APP_LOCK_AVAILABLE \? <View[\s\S]*?Require Face\/Fingerprint unlock/);
  assert.match(chat,/useState\(!APP_LOCK_AVAILABLE\)/);
  assert.match(chat,/if \(!APP_LOCK_AVAILABLE\) return;\s+const checkLock/);
  assert.match(chat,/APP_LOCK_AVAILABLE && isLocked \? \(/);
  const { expo } = JSON.parse(read('app.json'));
  for (const dependency of ['expo-secure-store','expo-local-authentication']) {
    assert.equal(expo.plugins.find(p=>Array.isArray(p)&&p[0]===dependency)[1].faceIDPermission,false);
  }
  assert.equal(expo.ios.usesAppleSignIn,true);
  console.log('PASS: iOS legacy lock cannot display, prompt or gate entry, data is preserved, and Android App Lock and native Apple sign-in are unchanged.');
})().catch(err=>{console.error(err);process.exitCode=1;});
