const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('features/billing/apple-subscriptions.tsx', 'utf8');
assert.match(source, /Restore App Store purchases<\/Text>\}[\s]*<\/Pressable>[\s]*<Pressable[^\n]*testID="ios-subscription-manage"[^\n]*manageAppleSubscriptions/);
const helper = source.slice(source.indexOf('const APPLE_SUBSCRIPTIONS_URL'), source.indexOf('export function AppleSubscriptions'));

async function run(nativeFails, linkingFails) {
  const calls = [];
  const manage = vm.runInNewContext(helper + '\nmanageAppleSubscriptions', {
    showManageSubscriptionsIOS: async () => {
      calls.push('storekit');
      if (nativeFails) throw new Error('Cannot present StoreKit UI');
    },
    Linking: { openURL: async url => {
      calls.push(url);
      if (linkingFails) throw new Error('Cannot open URL');
    } },
    Alert: { alert: (title, detail) => {
      assert.match(detail, /Settings.*Apple Account.*Subscriptions/);
      calls.push('settings instructions');
    } },
  });
  await manage();
  return calls;
}

(async () => {
  const appleUrl = 'https://apps.apple.com/account/subscriptions';
  assert.deepEqual(await run(false, false), ['storekit']);
  assert.deepEqual(await run(true, false), ['storekit', appleUrl]);
  assert.deepEqual(await run(true, true), ['storekit', appleUrl, 'settings instructions']);
  console.log('PASS: native subscription management and safe fallbacks');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
