// Source-only; this intentionally does not start Expo, connect to Gateway, sign, or build.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const process = require('node:process');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
process.chdir(root);
const fixtures = fs.readdirSync(__dirname)
  .filter(file => /^test-ios-.+\.cjs$/.test(file))
  .concat(['test-in-app-companion-slot.cjs', 'test-agent-model-catalog.cjs'])
  .sort();
for (const fixture of fixtures) {
  cp.execFileSync(process.execPath, [path.join(__dirname, fixture)], { stdio: 'inherit' });
}
console.log('Verified ' + fixtures.length + ' iOS/cross-platform source fixtures.');
if (process.argv.includes('--fixtures-only')) process.exit(0);

const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
const options = ts.parseJsonConfigFileContent(config.config || {}, ts.sys, root);
// The maintainer's local checkouts may share a node_modules junction. Check
// the candidate checkout's agent client source, not a stale packaged sibling.
options.options.paths = {...options.options.paths, '@expertai/client': ['./packages/pi-client/src/index.ts']};
options.options.noEmit = true;
options.options.incremental = false;
const diagnostics = [
  ...(config.error ? [config.error] : []), ...options.errors,
  ...ts.getPreEmitDiagnostics(ts.createProgram(options.fileNames, options.options)),
];
if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: name => name, getCurrentDirectory: () => root, getNewLine: () => '\n',
  }));
  process.exitCode = 1;
} else console.log('Verified full no-emit iOS candidate TypeScript with source-mapped agent client.');
