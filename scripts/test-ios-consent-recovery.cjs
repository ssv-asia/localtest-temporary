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
let expandedPolicy = null;
let openedPolicy = null;
const modal = compile('features/auth/ios-ai-consent-modal.tsx', (name) => {
  if (name === 'react') return { useState: () => [expandedPolicy, next => { expandedPolicy = next; }], useEffect() {} };
  if (name === '@/lib/open-external-url') return { openExternalUrl: (url) => { openedPolicy = url; } };
  if (name === 'react/jsx-runtime') return { jsx: element, jsxs: element };
  if (name === 'react-native') return { Modal: 'Modal', Pressable: 'Pressable', Text: 'Text', ScrollView: 'ScrollView', useWindowDimensions: () => ({height: 320}), StyleSheet: { create: (x) => x } };
  if (name === 'react-native-safe-area-context') return {useSafeAreaInsets:()=>({top:24,bottom:16})};
  if (name === '@/constants/theme') return { Colors: { light: {} }, Fonts: {} };
  return {};
});
function buttons(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return Array.from(node).flatMap(buttons);
  if (node.props.accessibilityRole === 'button') return [node.props.accessibilityLabel ?? (Array.isArray(node.props.children) ? node.props.children[0] : node.props.children).props.children];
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
function findBy(node, predicate) {
  if (!node || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) return Array.from(node).map(child => findBy(child, predicate)).find(Boolean);
  return predicate(node.props) ? node : findBy(node.props?.children, predicate);
}
function checkDisclosure() {
  const props = {visible:true,busy:false,error:null,primaryColors:{accent:"#2563EB",onTint:"#FFFFFF"},onClose(){},onAccept(){},onWithdraw(){}};
  const render = receipt => modal.IosAiConsentModal({...props,receipt});
  const notice = {policyVersion:'ios-ai-test',accepted:false,categories:['Chat messages and conversation context', 'Photos you attach'],
    recipients:[{name:'OpenRouter',purpose:'Routes your messages'}, {name:'Groq',purpose:'Generates replies'},
      {name:'Google',purpose:'Processes the photos you attach'}],
    policyUrl:'https://ssv.asia/privacy-policy/'};
  const disclosure = render(notice);
  const text = renderedText(disclosure);
  assert.match(text,/The Expert AI Gateway sends your request to OpenRouter\. The reply comes back through the Expert AI Gateway to the app\./);
  assert.match(text,/relevant chat history[\s\S]+Photos you attach/);
  assert.match(text,/local notes either way[\s\S]+without sending your draft/);
  assert.doesNotMatch(text,/Groq|Google/);
  assert.deepEqual(buttons(disclosure), ['Who processes my data?', 'Allow AI data sharing and start using AI', 'Not now, continue with notes only']);
  const primary = findBy(disclosure, props => props.testID === 'ios-consent-primary-action');
  assert.equal(primary.props.style.at(-1).backgroundColor, '#2563EB');
  const info = findBy(disclosure, props => props.testID === 'ios-consent-scroll-content');
  const footer = findBy(disclosure, props => props.testID === 'ios-consent-pinned-actions');
  const bounded = findBy(disclosure, props => props.accessibilityViewIsModal === true);
  assert.equal(bounded.props.style.at(-1).maxHeight, 256);
  assert.equal(info.props.keyboardShouldPersistTaps, 'handled');
  assert.deepEqual(buttons(info), ['Who processes my data?']);
  assert.deepEqual(buttons(footer), ['Allow AI data sharing and start using AI', 'Not now, continue with notes only']);
  assert.equal(footer.props.style[0].flexShrink, 0);
  assert.equal(primary.props.children[0].props.style[0].color, '#FFFFFF');
  const secondary = findBy(disclosure, props => props.accessibilityRole === 'button' &&
    props.children?.[0]?.props?.children === 'Not now, continue with notes only');
  assert.equal(secondary.props.style.at(-1).backgroundColor, 'transparent');
  assert.equal(secondary.props.accessibilityState.disabled, false);
  const busy = modal.IosAiConsentModal({...props,receipt:notice,busy:true});
  assert.equal(buttons(busy)[1],buttons(disclosure)[1]);
  assert.ok(findBy(busy, props => props?.testID === 'ios-consent-action-spinner'));
  assert.equal(findBy(busy, props => props?.testID === 'ios-consent-checking'),undefined);
  const policyLink = findBy(disclosure, props => props.accessibilityRole === 'link');
  policyLink.props.onPress();
  assert.equal(openedPolicy,notice.policyUrl);
  const details = findBy(disclosure, props => props.testID === 'ios-consent-processor-details');
  assert.equal(details.props.accessibilityRole,'button');
  assert.equal(details.props.accessibilityState.expanded,false);
  details.props.onPress();
  const expanded = render(notice);
  assert.equal(findBy(expanded, props => props.testID === 'ios-consent-processor-details').props.accessibilityState.expanded,true);
  assert.match(renderedText(expanded),/Groq[\s\S]+Generates replies[\s\S]+Google[\s\S]+Processes the photos you attach/);
  assert.deepEqual(buttons(findBy(expanded, props => props.testID === 'ios-consent-pinned-actions')),
    ['Allow AI data sharing and start using AI', 'Not now, continue with notes only']);
  const photo = modal.IosAiConsentModal({...props,receipt:notice,purpose:'photo'});
  assert.deepEqual(buttons(findBy(photo, props => props.testID === 'ios-consent-pinned-actions')),
    ['Allow AI photo sharing', 'Not now']);
  assert.match(renderedText(photo),/existing text-chat permission does not change/);
  assert.match(renderedText(photo),/photo you choose[\s\S]*relevant chat history/);
  const changed = render({...notice,policyVersion:'ios-ai-next'});
  assert.equal(findBy(changed, props => props.testID === 'ios-consent-processor-details').props.accessibilityState.expanded,false);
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
  check(new transport.IosReviewContractError('unavailable'), ['Try again', 'Keep AI off']);
  check(new transport.IosReviewContractError('version_changed'), ['Try again', 'Keep AI off']);
  check(new IosAiSessionUpgradeError('reauthenticate'), ['Sign in again', 'Keep AI off']);
  assert.equal(fetchCalls, 2);
  console.log('PASS existing iOS account: missing/disabled consent capability closes without an Allow or retry loop; transient and reauthentication paths stay usable.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
