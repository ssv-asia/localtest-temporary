const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function compile(file, requireMock) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
  }}).outputText, { exports, require: requireMock, URL });
  return exports;
}

const contract = compile('features/auth/ios-review-contract-proposal.ts', () => { throw Error('Unexpected import'); });
const transport = compile('features/auth/ios-review-transport-staged.ts', () => contract);
class IosAiSessionUpgradeError extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}
let fetchCalls = 0;
const hook = compile('features/auth/use-verified-ios-consent.ts', (name) => {
  if (name === './ios-review-transport-staged') return transport;
  if (name === '@/lib/auth') return { IosAiSessionUpgradeError };
  if (name === '@/lib/gateway-client') return { GATEWAY_BASE_URL: 'https://fixture.invalid/' };
  return {};
});
const element = (type, props) => ({ type, props });
const modal = compile('features/auth/ios-ai-consent-modal.tsx', (name) => {
  if (name === 'react/jsx-runtime') return { jsx: element, jsxs: element };
  if (name === 'react-native') return { Modal: 'Modal', Pressable: 'Pressable', Text: 'Text', StyleSheet: { create: (x) => x } };
  if (name === '@/constants/theme') return { Colors: { light: {} }, Fonts: {} };
  return {};
});
function buttons(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return Array.from(node).flatMap(buttons);
  if (node.props.accessibilityRole === 'button') return [node.props.children.props.children];
  return buttons(node.props.children);
}
function check(error, actions) {
  const recovery = hook.describeIosConsentFailure(error);
  const rendered = modal.IosAiConsentModal({ visible: true, busy: false, receipt: null,
    error: recovery.error, onClose() {},
    onRetry: recovery.recovery === 'retry' ? () => {} : undefined,
    onReauthenticate: recovery.recovery === 'sign_in' ? () => {} : undefined,
  });
  assert.deepEqual(buttons(rendered), actions);
}
function renderedText(node) {
  if (typeof node === 'string') return node;
  if (!node || typeof node !== 'object') return '';
  if (Array.isArray(node)) return Array.from(node).map(renderedText).join(' ');
  return renderedText(node.props?.children);
}
function checkDisclosure() {
  const props = {visible:true,busy:false,error:null,onClose(){},onAccept(){},onWithdraw(){}};
  const render = receipt => modal.IosAiConsentModal({...props,receipt});
  const notice = {accepted:false,categories:['Chat messages and conversation context'],
    recipients:[{name:'OpenRouter',purpose:'Routes your messages'}, {name:'Named Model Host',purpose:'Generates replies'}],
    policyUrl:'https://ssv.asia/privacy-policy/'};
  const disclosure = render(notice);
  const text = renderedText(disclosure);
  assert.match(text,/Expert AI uses OpenRouter/);
  assert.match(text,/Named Model Host/);
  assert.match(text,/Chat messages and conversation context/);
  assert.match(text,/Local notes are available without sharing/);
  assert.deepEqual(buttons(disclosure), ['Allow AI data sharing','Not now']);
  assert.doesNotMatch(renderedText(render(null)),/OpenRouter/);
  assert.doesNotMatch(renderedText(render({...notice,recipients:notice.recipients.slice(1)})),/OpenRouter/);
  const agentSource = fs.readFileSync('features/agent/components/agent-chat-gateway-runtime.tsx','utf8');
  assert.match(agentSource,/IosAgentConsentRequired && !error.paired/);
  assert.match(agentSource,/<IosAiConsentModal/);
}
(async () => {
  checkDisclosure();
  // Production-style missing route or explicit false capability must stop before
  // token rotation, consent write, or any prompt dispatch.
  let status = 404;
  const gateway = transport.createStagedIosReviewClient('https://fixture.invalid/', async (_url, request) => {
    assert.equal(request.method, 'GET');
    assert.equal(request.body, undefined);
    fetchCalls++;
    return { status, json: async () => ({ supportsFullIosAiConsent: false, supportsIosAiSessionUpgrade: false }) };
  });
  await assert.rejects(gateway.canUpgradeAiSession('synthetic-existing-session'), error => {
    check(error, ['Close']);
    return true;
  });
  assert.equal(fetchCalls, 1);
  status = 200;
  assert.equal(await gateway.canUpgradeAiSession('synthetic-existing-session'), false);
  check(new transport.IosReviewContractError('unsupported'), ['Close']);
  check(new transport.IosReviewContractError('unavailable'), ['Try again', 'Not now']);
  check(new transport.IosReviewContractError('version_changed'), ['Try again', 'Not now']);
  check(new IosAiSessionUpgradeError('reauthenticate'), ['Sign in again', 'Not now']);
  assert.equal(fetchCalls, 2);
  console.log('PASS existing iOS account: missing/disabled consent capability closes without an Allow or retry loop; transient and reauthentication paths stay usable.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
