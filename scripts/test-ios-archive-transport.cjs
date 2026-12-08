const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function gateway(fetch) {
  const text = fs.readFileSync('lib/gateway-client.ts', 'utf8');
  const js = ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  const requireStub = name => ({
    'expo/fetch': { fetch },
    'react-native': { Platform: { OS: 'ios' } },
    'expo-file-system/legacy': { documentDirectory: 'mock://documents/' },
  })[name];
  vm.runInNewContext(js, { exports, require: requireStub, AbortController, Error, setTimeout, clearTimeout, process });
  return exports.resilientFetch;
}

(async () => {
  const requested = [];
  const network = gateway(async url => {
    requested.push(url);
    if (requested.length === 1) throw new Error('Network request failed');
    return new Response(null, { status: 200 });
  });
  await assert.rejects(() => network('/archive-file', { method: 'POST' }, { singleAttempt: true }), /Network request failed/);
  assert.equal(requested.length, 1, 'transport failure must not replay a create-only POST');

  let proxyCalls = 0;
  const proxy = gateway(async () => {
    proxyCalls++;
    return new Response(null, { status: 503 });
  });
  assert.equal((await proxy('/archive-file', { method: 'POST' }, { singleAttempt: true })).status, 503);
  assert.equal(proxyCalls, 1, 'HTTP 503 must not try another origin');

  let readCalls = 0;
  const ordinary = gateway(async () => {
    readCalls++;
    if (readCalls === 1) throw new Error('Network request failed');
    return new Response(null, { status: 200 });
  });
  assert.equal((await ordinary('/archive-file', {}, { retries: 0 })).status, 200);
  assert.equal(readCalls, 2, 'ordinary reads still fall back to another origin');
  console.log('PASS iOS transport: create-only writes never replay and existing read fallback remains intact.');
})().catch(err => { console.error(err); process.exitCode = 1; });
