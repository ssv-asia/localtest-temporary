import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkProductionIosCapabilities} from './verify-ios-release-capabilities.mjs';

const baseline = {supportsFullIosAiConsent: true, supportsIosAiSessionUpgrade: true,
  aiConsentVersion: 'reviewed-revision', supportsVerifiedDeletion: true, supportsDeletionSessionGrant: true};
const fixture = (payload, status = 200, cache = 'private, no-store') => async (url, options) => {
  assert.equal(url, 'https://api.ssv.asia/account/capabilities');
  assert.equal(options.headers.Authorization, 'Bearer synthetic');
  assert.equal(options.redirect, 'error');
  return Response.json(payload, {status, headers: {'cache-control': cache}});
};
test('a matching, private production capability response passes', async () => {
  await checkProductionIosCapabilities({token: 'synthetic', fetcher: fixture(baseline)});
});
test('a healthy endpoint with a feature disabled is not release-ready', async () => {
  for (const key of Object.keys(baseline)) {
    await assert.rejects(checkProductionIosCapabilities({token: 'synthetic', fetcher: fixture({...baseline, [key]: null})}));
  }
});
test('missing route, stale sign-in, or a cached response fail', async () => {
  for (const fetcher of [fixture({}, 404), fixture({}, 401), fixture(baseline, 200, 'public, max-age=60')]) {
    await assert.rejects(checkProductionIosCapabilities({token: 'synthetic', fetcher}));
  }
});
test('missing test session makes no network request', async () => {
  await assert.rejects(checkProductionIosCapabilities({fetcher: () => assert.fail('no fetch')}));
});

test('distribution requires full Agent capabilities and separate AEC availability', async () => {
  const full = {...baseline, supportsIosCloudDurableJobs:true, supportsPairedIosAiConsent:true};
  const route = async (url, options) => {
    assert.equal(options.headers.Authorization,'Bearer synthetic');
    if (url.endsWith('/account/capabilities')) return fixture(full)(url, options);
    assert.equal(url,'https://api.ssv.asia/v1/vault/access');
    return Response.json({ok:true,aec:true,aiSynthesis:false},{headers:{'cache-control':'private, no-store'}});
  };
  await checkProductionIosCapabilities({token:'synthetic',requireFullAgent:true,fetcher:route});
  await assert.rejects(checkProductionIosCapabilities({token:'synthetic',requireFullAgent:true,fetcher:fixture(baseline)}),/Cloud jobs/);
  await assert.rejects(checkProductionIosCapabilities({token:'synthetic',requireFullAgent:true,fetcher:async(url,opts)=>url.endsWith('/account/capabilities')?route(url,opts):Response.json({}, {status:403})}),/vault status/);
});
