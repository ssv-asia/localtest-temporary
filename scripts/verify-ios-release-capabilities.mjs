import {pathToFileURL} from 'node:url';

const url = 'https://api.ssv.asia/account/capabilities';

export async function checkProductionIosCapabilities({token, fetcher = fetch}) {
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
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    await checkProductionIosCapabilities({token: process.env.IOS_RELEASE_TEST_SESSION});
    console.log('The production Gateway reports consent and deletion available for the release-test account.');
  } catch (error) {
    console.error('iOS release check failed:', error.message);
    process.exitCode = 1;
  }
}
