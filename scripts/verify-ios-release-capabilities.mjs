import {pathToFileURL} from 'node:url';

const url = 'https://api.ssv.asia/account/capabilities';

export async function checkProductionIosCapabilities({token, fetcher = fetch, requireFullAgent = false}) {
  if (typeof token !== 'string' || !token || token.length > 8192 || /\s/.test(token))
    throw new Error('A dedicated iOS release-test session is required.');
  const response = await fetcher(url, {
    headers: {Authorization: 'Bearer ' + token},
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  if (response.status !== 200) {
    throw new Error('Authenticated Gateway check returned HTTP ' + response.status + '.');
  }
  const cache = response.headers.get('cache-control') ?? '';
  if (!/\bno-store\b/i.test(cache)) throw new Error('Private capability discovery must not be cached.');
  const cap = await response.json();
  if (cap?.supportsFullIosAiConsent !== true || cap?.supportsIosAiSessionUpgrade !== true ||
      typeof cap?.aiConsentVersion !== 'string' || !cap.aiConsentVersion.trim())
    throw new Error('AI consent is not enabled for the release-test account.');
  if (cap.supportsVerifiedDeletion !== true || cap.supportsDeletionSessionGrant !== true)
    throw new Error('Verified account deletion is not enabled for the release-test account.');
  if (!requireFullAgent) return;
  if (cap.supportsIosCloudDurableJobs !== true || cap.supportsPairedIosAiConsent !== true)
    throw new Error('Signed-in Cloud jobs and paired Agent consent are not both enabled.');
  const vault = await fetcher('https://api.ssv.asia/v1/vault/access', {
    headers: {Authorization: 'Bearer ' + token}, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000),
  });
  if (vault.status !== 200 || !/\bno-store\b/i.test(vault.headers.get('cache-control') ?? ''))
    throw new Error('Entitled AEC availability could not be verified.');
  const access = await vault.json();
  if (access?.ok !== true || access.aec !== true || access.aiSynthesisReady?.aec !== true)
    throw new Error('AEC grounded answering is not enabled for the release-test account.');
  // Never query a founder-only vault or wait for the personal GitHub scheduler in this workflow.

}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    await checkProductionIosCapabilities({token: process.env.IOS_RELEASE_TEST_SESSION, requireFullAgent: process.argv.includes('--require-full-agent')});
    console.log('The production Gateway passed the requested capability checks for the release-test account.');
  } catch (error) {
    console.error('iOS release check failed:', error.message);
    process.exitCode = 1;
  }
}
