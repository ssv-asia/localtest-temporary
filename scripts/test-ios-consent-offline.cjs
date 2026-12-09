const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const read = file => fs.readFileSync(file, 'utf8');
function compile(path, inject = () => { throw Error('Unexpected import'); }) {
  const mod = {};
  new Function('exports', 'require', ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText)(mod, inject);
  return mod;
}
const contract = compile('features/auth/ios-review-contract-proposal.ts');
let stored;
const file = {
  documentDirectory: 'file:///mock-container/Documents/',
  async getInfoAsync() { return { exists: stored !== undefined }; },
  async readAsStringAsync() { return stored; },
  async writeAsStringAsync(_path, value) { stored = value; },
};
const queue = compile('features/auth/ios-consent-offline.ts', name => name === 'expo-file-system/legacy' ? file : contract);
const a = 'a'.repeat(32), b = 'b'.repeat(32);
const notice = { policyVersion: 'ios-ai-v1', accepted: false, categories: ['Prompts and relevant context'],
  recipients: [{ name: 'OpenRouter', purpose: 'Route chat requests' }], policyUrl: 'https://ssv.asia/privacy-policy/' };
const verified = { ...notice, accepted: true };
let confirmations = 0;
const confirm = async () => { confirmations++; return verified; };
const current = async () => true;
function elements(node, type) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(child => elements(child, type));
  return (node.type === type ? [node] : []).concat(elements(node.props?.children, type));
}
const modal = compile('features/auth/ios-ai-consent-modal.tsx', name => {
  if (name === 'react') return {useState:()=>[null,()=>{}],useEffect(){}};
  if (name === 'react/jsx-runtime') {
    const create = (type, props) => ({ type, props });
    return { jsx: create, jsxs: create };
  }
  if (name === 'react-native') return { Modal:'Modal', Pressable:'Pressable', Text:'Text', View:'View', ScrollView:'ScrollView', StyleSheet:{create:x=>x} };
  if (name === '@/constants/theme') return { Colors:{light:{}}, Fonts:{} };
  return {};
});
const buttons = props => elements(modal.IosAiConsentModal({visible:true, isDark:false, busy:false, error:null,
  cloudCheckIn:false, onCloudCheckIn(){}, onAccept(){}, onWithdraw(){}, onClose(){}, ...props}), 'Pressable')
  .filter(node => node.props.accessibilityRole === 'button').map(node => node.props.accessibilityLabel ?? (Array.isArray(node.props.children) ? node.props.children[0] : node.props.children).props.children);
(async () => {
  assert.equal(await queue.getOfflineIosConsent(a), null);
  assert.equal(await queue.queueOfflineIosConsent(a, notice), false, 'no unseen policy can be accepted');
  await queue.reconcileOfflineIosConsent(a, notice, confirm, current);
  assert.equal(confirmations, 0);
  assert.equal(await queue.queueOfflineIosConsent(b, notice), false, 'cannot borrow another session’s policy');
  assert.equal(await queue.queueOfflineIosConsent(a, { ...notice, categories: ['Photos'] }), false, 'cache may not authorize other data');
  assert.equal(await queue.queueOfflineIosConsent(a, notice), true);
  assert.equal((await queue.getOfflineIosConsent(a)).pending, true);
  assert.equal(await queue.cancelOfflineIosConsent(b, notice), false);
  assert.equal(await queue.cancelOfflineIosConsent(a, notice), true);
  assert.equal((await queue.getOfflineIosConsent(a)).pending, false);
  assert.equal((await queue.reconcileOfflineIosConsent(a, notice, confirm, current)).receipt.accepted, false);
  assert.equal(confirmations, 0, 'cancel prevents a later consent write');
  assert.equal(await queue.queueOfflineIosConsent(a, notice), true);
  assert.equal((await queue.getOfflineIosConsent(a)).policy.accepted, false, 'pending metadata is never a grant');
  assert.equal((await queue.reconcileOfflineIosConsent(a, notice, confirm, async () => false)).receipt.accepted, false);
  assert.equal(confirmations, 0, 'signed-out/switch-in-flight cannot confirm');
  const changed = { ...notice, recipients: [{ name: 'OpenRouter', purpose: 'New purpose' }] };
  assert.equal((await queue.reconcileOfflineIosConsent(a, changed, confirm, current)).reviewChanged, true);
  assert.equal(confirmations, 0, 'same version with differing purpose still requires a new review');
  assert.equal(await queue.queueOfflineIosConsent(a, changed), true);
  const changedAccepted = { ...changed, accepted: true };
  const proofMismatch = async () => ({ ...changedAccepted, recipients: notice.recipients });
  await assert.rejects(queue.reconcileOfflineIosConsent(a, changed, proofMismatch, current));
  assert.equal((await queue.getOfflineIosConsent(a)).policy.accepted, false, 'mismatched acknowledgment must not unlock sending');
  const proveFresh = async () => { confirmations++; return changedAccepted; };
  const results = await Promise.all([queue.reconcileOfflineIosConsent(a, changed, proveFresh, current),
    queue.reconcileOfflineIosConsent(a, changedAccepted, proveFresh, current)]);
  assert.equal(confirmations, 1, 'concurrent sheets sync an offline action once');
  assert.equal(results[0].receipt.accepted, true);
  assert.equal((await queue.getOfflineIosConsent(a)).pending, false);
  await queue.cacheVerifiedIosConsent(a, notice);
  assert.equal(await queue.queueOfflineIosConsent(a, notice), true);
  stored = JSON.stringify({ ...JSON.parse(stored), checkedAt: Date.now() - 86400001 });
  assert.equal(await queue.getOfflineIosConsent(a), null, 'expired policy is never queued or synced');
  assert.equal(await queue.queueOfflineIosConsent(a, notice), false);
  await queue.reconcileOfflineIosConsent(a, notice, confirm, current);
  assert.equal(confirmations, 1);
  assert.doesNotMatch(stored, /bearer|token|attachment|draft/i);
  assert.deepEqual(buttons({ offline:true, receipt:notice }), ['Who processes my data?', 'Allow when online', 'Not now, continue with notes only']);
  assert.deepEqual(buttons({ offline:true, pending:true, receipt:notice }), ['Who processes my data?', 'Cancel saved choice', 'Close']);
  assert.deepEqual(buttons({ offline:true, receipt:null, information:'Connect to review' }), ['Keep AI off']);
  const hook = read('features/auth/use-verified-ios-consent.ts');
  assert.match(hook, /if \(network && disconnected\(network\)\)[\s\S]*?recordAck\(\{ token, accepted: false \}\);[\s\S]*?return;/);
  assert.match(hook, /const result = sid \? await reconcileOfflineIosConsent\(sid, verified/);
  assert.match(hook, /if \(Platform\.OS !== 'ios' \|\| !visible\) return cancel/);
  assert.match(hook, /if \(state\?\.offline\)[\s\S]*?queueOfflineIosConsent[\s\S]*?return;[\s\S]*?gateway.decideConsent/);
  console.log('PASS iOS offline consent: read-only disclosure, session and age boundaries, exact live proof, deduplication, and no offline approval without verified recipients.');
})().catch(error => { console.error(error); process.exitCode = 1; });
