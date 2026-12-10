const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const mod = {};
const code = ts.transpileModule(fs.readFileSync('features/agent/gateway-cloud-tool-manifest.ts', 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}
}).outputText;
new Function('exports', code)(mod);
const known = {name:'archive_list',description:'List owned archives'};
const future = {name:'knowledge_cite_sources',description:'Cite authorized sources',inputSchema:{type:'object',properties:{query:{type:'string'}}}};
const tools = [known, future, future, {...known,name:'paired_computer'}, {...known,name:'notes_bad_schema',inputSchema:{type:'string'}}];
const names = x => x.map(t=>t.function.name);
assert.deepEqual(names(mod.parseGatewayCloudTools({tools}, false)), ['archive_list']);
assert.deepEqual(names(mod.parseGatewayCloudTools({tools}, true)), []);
assert.deepEqual(names(mod.parseGatewayCloudTools({tools,executionAvailable:true}, true)), ['archive_list','knowledge_cite_sources']);
assert.deepEqual(names(mod.parseGatewayCloudTools({tools,executionAvailable:true,available:false}, true)), []);
assert.equal(mod.parseGatewayCloudTools({tools:[{...future,inputSchema:{type:'object',description:'x'.repeat(12001)}}],executionAvailable:true},true).length, 0);
const actualClient = {};
const clientJs = ts.transpileModule(fs.readFileSync('lib/cloud-agent.ts','utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}
}).outputText;
let body = {};
const discovered = { list: true };
const requests = [];
const dependencies = {
  '@/features/agent/gateway-cloud-tool-manifest': mod,
  '@/features/agent/ios-archive-action': { parseIosArchiveDiscovery: value => {
    assert.equal(value, body);
    return discovered;
  }},
  '@/lib/gateway-client': { resilientFetch: async (path, options) => {
    requests.push([path, options.headers.Authorization]);
    return { ok: true, json: async () => body };
  }},
  '@/lib/chat-jobs': {},
};
new Function('exports', 'require', clientJs)(actualClient, name => {
  assert.ok(Object.hasOwn(dependencies, name), name);
  return dependencies[name];
});
(async () => {
  body = {tools};
  assert.deepEqual(await actualClient.loadCloudAgentCatalog('fixture', true), { tools: [], archiveActions: discovered, archiveFocusIntent: 'choose-archive' });
  body = {tools, executionAvailable:true};
  const verified = await actualClient.loadCloudAgentCatalog('fixture', true);
  assert.deepEqual(names(verified.tools), ['archive_list','knowledge_cite_sources']);
  assert.equal(verified.archiveActions, discovered);
  assert.equal(verified.archiveFocusIntent, 'choose-archive');
  assert.deepEqual(requests, Array(2).fill(['/v1/agent/cloud/tools','Bearer fixture']));
  console.log('PASS Gateway controls server knowledge tools; rejects unverified, invalid, oversized and local tool schemas.');
})().catch(error => { console.error(error); process.exitCode = 1; });
