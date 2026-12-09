const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function compile(name, dependencies = {}, fetch) {
  const out = {};
  new Function('exports', 'require', 'fetch', ts.transpileModule(fs.readFileSync(name, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText)(out, (id) => {
    assert.ok(Object.hasOwn(dependencies, id), id);
    return dependencies[id];
  }, fetch);
  return out;
}
const dependencies = {
  '@/lib/gateway-client': { GATEWAY_BASE_URL: 'https://gateway.example.test' },
  './vault-lookup-contract': compile('features/writing/vault-lookup-contract.ts'),
};
let body, status, calls = 0;
const ac = new AbortController();
const api = compile('features/writing/inline-aec-answer.ts', dependencies, async (url, options) => {
  calls++;
  assert.equal(url, 'https://gateway.example.test/v1/vault/aec/answer');
  assert.equal(options.redirect, 'error');
  assert.equal(options.method, 'POST');
  assert.equal(options.signal, ac.signal);
  assert.equal(options.headers.Authorization, 'Bearer signed-fixture');
  assert.deepEqual(JSON.parse(options.body), { query: 'fire door' });
  return { ok: status === 200, status, json: async () => body };
});
const submit = () => api.requestInlineAecAnswer('fire door', 'signed-fixture', ac.signal);

(async () => {
  status = 200;
  body = { answer: 'Use test evidence [3].', sources: [{ index: 3, source: 'Test [title](https://example.test)\nnext', excerpt: 'do not retain' }] };
  const answer = await submit();
  assert.equal(answer.grounded, true);
  assert.equal(answer.text, 'Use test evidence [3].\n\n**AEC vault sources**\n\n\\[3\\] Test \\[title\\]\\(https://example.test\\) next');
  assert.doesNotMatch(answer.text, /do not retain/);
  await assert.rejects(api.requestInlineAecAnswer('hi', 'signed-fixture', ac.signal), /single-line/);
  await assert.rejects(api.requestInlineAecAnswer('fire\ndoor', 'signed-fixture', ac.signal), /single-line/);
  await assert.rejects(api.requestInlineAecAnswer('fire door', '', ac.signal), /Sign in/);
  assert.equal(calls, 1);
  body = { answer: null, sources: [] };
  assert.equal(await submit(), null);
  for (status of [401, 403, 429, 503]) await assert.rejects(submit(), /vault/);
  status = 200;
  for (body of [
    null,
    {},
    { answer: null, sources: [{ index: 1, source: 'Not empty' }] },
    { answer: 'Unsupported citation [2]', sources: [{ index: 1, source: 'Another source' }] },
    { answer: 'Fabricated additional citation [1] [2]', sources: [{ index: 1, source: 'One source' }] },
    { answer: 'No citation', sources: [{ index: 1, source: 'Uncited' }] },
    { answer: 'One citation [1]', sources: [{ index: 1, source: 'A' }, { index: 1, source: 'B' }] },
  ]) await assert.rejects(submit(), /verify/);
  console.log('PASS inline AEC: signed bounded request, checked source indexes, verified zero-hit, denied/error do not masquerade as misses');
})().catch((error) => { console.error(error); process.exitCode = 1; });
