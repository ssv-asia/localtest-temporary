import {pathToFileURL} from 'node:url';

const url = 'https://api.ssv.asia/account/capabilities';

export async function checkProductionIosCapabilities({token, fetcher = fetch, requireFullAgent = false, verifyInlineAec = false, skipAec = false}) {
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
  if (skipAec) return;
  const vault = await fetcher('https://api.ssv.asia/v1/vault/access', {
    headers: {Authorization: 'Bearer ' + token}, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000),
  });
  if (vault.status !== 200 || !/\bno-store\b/i.test(vault.headers.get('cache-control') ?? ''))
    throw new Error('Entitled AEC availability could not be verified.');
  const access = await vault.json();
  if (access?.ok !== true || access.aec !== true)
    throw new Error('AEC access is not enabled for the release-test account.');
  if (!verifyInlineAec && access.aiSynthesisReady?.aec !== true)
    throw new Error('AEC grounded answering is not enabled for the release-test account.');
  if (verifyInlineAec) {
    const aec = await fetcher('https://api.ssv.asia/v1/vault/aec/answer', {
      method: 'POST',
      headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
      body: JSON.stringify({query: 'What does the AEC vault say about fire doors?'}),
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(25000),
    });
    if (aec.status !== 200 || !/\bno-store\b/i.test(aec.headers.get('cache-control') ?? ''))
      throw new Error('The live inline AEC answer could not be verified.');
    const answer = await aec.json();
    const sources = answer?.sources;
    const shown = new Set(typeof answer?.answer === 'string'
      ? [...answer.answer.matchAll(/\[(\d+)\]/g)].map(([, index]) => Number(index)) : []);
    if (!Array.isArray(sources) || !shown.size || sources.length !== shown.size ||
      sources.some(source => typeof source?.source !== 'string' || !source.source.trim() || !shown.delete(source.index)) || shown.size)
      throw new Error('The live inline AEC answer did not return corresponding citations.');
  }
  // Never query a founder-only vault or wait for the personal GitHub scheduler in this workflow.

}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    await checkProductionIosCapabilities({token: process.env.IOS_RELEASE_TEST_SESSION, requireFullAgent: process.argv.includes('--require-full-agent'), verifyInlineAec: process.argv.includes('--verify-inline-aec'), skipAec: process.argv.includes('--skip-aec')});
    console.log('The production Gateway passed the requested capability checks for the release-test account.');
  } catch (error) {
    console.error('iOS release check failed:', error.message);
    process.exitCode = 1;
  }
}
