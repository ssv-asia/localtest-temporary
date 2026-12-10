const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const load = (p, requireMock = require) => {
  const exports = {};
  const out = ts.transpileModule(read(p), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('exports', 'require', out)(exports, requireMock);
  return exports;
};
const contract = load('features/agent/ios-archive-action.ts');
const parse = contract.parseIosArchiveIntent;
const archive = { id: '1234567890abcdef1234', name: 'Studio', source: 'github-user', visibility: 'private', repoFullName: 'ssv/studio' };
const exact = '  Preserve the indentation.  \n\n';
assert.deepEqual(parse('List files in my archive', false), { kind: 'list' });
assert.deepEqual(parse('search the selected archive for budget', false), null);
assert.deepEqual(parse('Search my archive for budget', false), { kind: 'search', query: 'budget' });
assert.deepEqual(parse('Read Notes/Budget.md from the archive.', false), { kind: 'read', path: 'Notes/Budget.md' });
assert.deepEqual(parse('/archive read .git/config.md', false), { kind: 'help' });
assert.deepEqual(parse('/archive read Notes/../budget.md', false), { kind: 'help' });
assert.deepEqual(parse('/archive edit Notes/Budget.md\n' + exact, false), { kind: 'preview', path: 'Notes/Budget.md', content: exact });
assert.equal(parse('Confirm', false), null);
assert.deepEqual(parse('Confirm', true), { kind: 'confirm' });
assert.deepEqual(parse('Cancel', true), { kind: 'cancel' });
assert.equal(parse('What is a cloud archive?', false), null);
assert.equal(contract.selectedArchiveAction({ kind: 'list' }), null);
assert.equal(contract.selectedArchiveAction({ kind: 'preview', path: 'a.md', content: 'a' }, {...archive, visibility:'public'}), null);
assert.equal(contract.selectedArchiveAction({ kind: 'preview', path: 'a.md', content: 'a' }, {...archive, source:'managed'}), null);
const remote = { available:true, executionAvailable:true, archiveActions:['archive_read','archive_write_anywhere'],
  archiveActionSchemas:{archive_read:{ description:'Read', inputSchema:{type:'object',additionalProperties:false} },
    archive_write_anywhere:{description:'Unsafe',inputSchema:{type:'object',additionalProperties:false}}} };
assert.deepEqual(contract.parseIosArchiveDiscovery(remote), ['archive_read']);
assert.deepEqual(contract.parseIosArchiveDiscovery({...remote,executionAvailable:false}), []);
assert.deepEqual(contract.parseIosArchiveDiscovery({...remote,archiveActionSchemas:{}}), []);
const fenced = contract.archiveResultForDisplay(exact);
const preview = 'Update a.md?\n\n' + fenced + '\n\nNothing has changed yet. Reply **Confirm** to apply this exact change. The approval expires in 15 minutes.\n\nArchive approval code: `000000000000000000000000`';
assert.ok(contract.archiveEditPreview(preview, exact));
assert.equal(contract.archiveEditPreview(preview, exact.trim()), null);
assert.equal(contract.archiveEditPreview(preview.split('Archive approval')[0], exact), null);
assert.match(contract.archiveResultForDisplay('```\n![x](https://untrusted.invalid/image)'), /^````text\n/);

const provider = load('features/agent/gateway-cloud-tool-manifest.ts');
let result = { status: 'completed', firstPartyOnly: true, servedModel: null, text: 'OK' };
const calls = [];
const transport = load('lib/cloud-agent.ts', (id) => {
  if (id === '@/features/agent/ios-archive-action') return contract;
  if (id === '@/features/agent/gateway-cloud-tool-manifest') return provider;
  if (id === '@/lib/gateway-client') return { resilientFetch: async (path, init, options) => {
    calls.push({ path, init, options, body: JSON.parse(init.body ?? 'null') });
    return new Response(JSON.stringify(result), { status: 201 });
  }};
  if (id === '@/lib/chat-jobs') return { createChatJob: () => { throw Error('Durable job transport must not run'); } };
  throw Error(id);
});
const basic = { token:'signed', conversationId:'chat', turnId:'attempt' };
async function main() {
  const path = 'Notes/Budget.md';
  await transport.startIosForegroundArchiveAction({ ...basic, action: { name:'archive_edit_preview', archive:'ssv/studio', path, content:exact } });
  assert.equal(calls[0].body.options.archiveAction.content, exact);
  assert.equal(calls[0].body.messages.length, 1);
  assert.equal(calls[0].body.tools, undefined);
  assert.equal(calls[0].options.singleAttempt, true);
  await assert.rejects(transport.startIosForegroundArchiveAction({ ...basic, action:{name:'archive_edit_confirm'} }), /Review/);
  assert.equal(calls.length, 1);
  await transport.startIosForegroundArchiveAction({ ...basic, action: {name:'archive_edit_confirm'}, approval:{request:'Preview exact text.', preview} });
  assert.equal(calls[1].body.messages.at(-2).content, preview);
  assert.equal(calls[1].body.messages.at(-1).content, 'Confirm');
  result = {...result, servedModel:'provider/model'};
  await assert.rejects(transport.startIosForegroundArchiveAction({ ...basic, action: {name:'archive_read', archiveId:archive.id, path} }), /verified first-party/);
  const ui = read('features/agent/components/agent-chat-gateway-runtime.tsx');
  assert.match(ui, /parseIosArchiveIntent\(promptText,/);
  assert.match(ui, /previousPreview\.assistant !== conversation\.messages/);
  assert.match(ui, /archiveEditRef\.current !== previousPreview/);
  assert.match(ui, /archiveEditRef\.current = null;\s*const cloudUserMessage = gatewayConfirm[^;]+;\s*await persist\(next\)/);
  assert.match(ui, /archiveResultForDisplay\(projected\)[\s\S]*?Type/);
  assert.match(ui, /if \(message\.localOnly\) return \[\]/);
  assert.match(ui, /Archive actions cannot be queued/);
  const composer = read('features/workspace/components/prompt-input/index.tsx');
  assert.match(composer, /const savedText = Platform\.OS === 'ios' && cloudMode[\s\S]*?\? text : trimmedText/);
  console.log('PASS iOS Agent archive discovery, selected signed operations, byte-exact preview, one-attempt confirmation, and isolated transcript.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
