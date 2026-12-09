const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const read = name => fs.readFileSync(name, 'utf8');
const calls = [];
let payload;
const exportsObj = {};
const code = ts.transpileModule(read('lib/admin-usage-client.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
new Function('exports', 'require', code)(exportsObj, moduleName => {
  assert.equal(moduleName, './admin-client');
  return { adminFetch: async (token, path, options) => { calls.push({ token, path, options }); return payload; } };
});
const { fetchAdminMemberUsage, fetchAdminUsageCatalog, fetchAdminRequestSample, fetchAdminMemberDiagnostics } = exportsObj;
const token = 'fixture-founder-session';
const email = 'member+test@example.com';
const signal = new AbortController().signal;
(async () => {
  payload = { ok: true, email, eligible: true, adminUsageEnabled: false, plan: 'Max', balancePaise: 15005,
    selectedModels: ['model-1', 'model-1'], history: [{ kind: 'grant', amountPaise: 15005, balanceAfter: 15005, createdAt: 1700000000, detail: 'private fixture' }] };
  const member = await fetchAdminMemberUsage(token, ' Member+Test@Example.com ', signal);
  assert.equal(member.balancePaise, 15005);
  assert.equal(member.adminUsageEnabled, false);
  assert.deepEqual(member.selectedModels, ['model-1']);
  assert.equal(member.history[0].detail, undefined);
  assert.equal(calls[0].path, '/admin/usage-member?email=member%2Btest%40example.com');
  for (const bad of [{...payload, email: 'other@example.com'}, {...payload, balancePaise: 1.5}, {...payload, eligible: undefined}]) {
    payload = bad;
    await assert.rejects(() => fetchAdminMemberUsage(token, email, signal), /verify/);
  }
  payload = { ok: true, models: [{id:'model-1',name:'Model 1',modality:'image',private:'hidden'}] };
  assert.deepEqual(await fetchAdminUsageCatalog(token, signal), [{id:'model-1',name:'Model 1',modality:'image'}]);
  payload = { email, requests: [{ok:true,tokens:51,content:'fixture'}, {ok:false,tokens:0}] };
  assert.deepEqual(await fetchAdminRequestSample(token,email,signal), {requests:2,failed:1,tokens:51});
  payload.requests[1].tokens = null;
  assert.equal((await fetchAdminRequestSample(token,email)).tokens, null);
  payload.email = 'someone-else@example.com';
  await assert.rejects(fetchAdminRequestSample(token,email), /verify/);
  payload = { ok:true, diagnostics:{
    sessions:{historyAvailable:false}, devices:{agentActiveCount:2, private:'drop'},
    usage:{lastChatRequestAt:1700000000, recordedPeriodTokens:42},
  } };
  assert.deepEqual(await fetchAdminMemberDiagnostics(token,email,signal),
    {activeAgents:2,lastChatRequestAt:1700000000,recordedPeriodTokens:42});
  assert.equal(calls.at(-1).path, '/admin/member-diagnostics?email=member%2Btest%40example.com');
  payload.diagnostics.sessions.historyAvailable = true;
  await assert.rejects(fetchAdminMemberDiagnostics(token,email), /Invalid/);
  assert.ok(calls.every((call) => call.token === token && call.options.method === 'GET'));
  assert.equal(calls[0].options.signal, signal);
  assert.match(read('lib/admin-client.ts'), /signal: init\?\.signal/);
  const panel = read('features/admin/admin-member-usage-panel.tsx');
  assert.match(panel, /usage\?\.scope === scope/);
  assert.match(panel, /controller.abort\(\)/);
  assert.match(panel, /not a session list, device activity, or a billing total/);
  assert.doesNotMatch(panel, /ADMIN_SECRET|\/admin\/usage-(grant|access)|method:\s*'POST'/);
  console.log('PASS authenticated read-only member billing/model catalog/request summary; exact account checks and minimal display.');
})().catch(error => { console.error(error); process.exitCode = 1; });
