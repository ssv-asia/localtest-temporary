const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const code = file => {
  const result = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file, reportDiagnostics: true, compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    },
  });
  assert.deepEqual(result.diagnostics, []);
  return result.outputText;
};
const jsx = (type, props) => ({ type, props });
const handle = {};
let state, ref;
const deps = {
  'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
  'react': {
    useState(initial) { state ??= initial; return [state, reducer => { state = reducer(state); }]; },
    useRef(initial) { ref ??= { current: initial }; return ref; }
  },
  'react-native': { View: 'view', Text: 'text', Pressable: 'button', ActivityIndicator: 'spinner' },
  '@expo/vector-icons': { Ionicons: 'icon' },
  '@/constants/theme': { Fonts: {} },
};
new Function('exports', 'require', code('features/archives/archive-outline.tsx'))(handle, name => deps[name]);
code('components/github-panel.tsx');
const row = (path, directory, editable = true) => ({ path, directory, editable });
const requests = [], opened = [];
let resolve;
const deferred = new Promise(r => { resolve = r; });
const render = () => handle.ArchiveOutline({
  roots: [row('vault/work', true), row('vault/readme.md', false), row('vault/image.png', false, false), row('not-vault/note.md', false)],
  basePath: 'vault', colors: {},
  loadChildren: path => { requests.push(path); return deferred; },
  openFolder: path => { opened.push(['folder', path]); },
  openFile: path => { opened.push(['file', path]); },
});
const find = (node, label) => {
  if (Array.isArray(node)) return node.map(item => find(item, label)).find(Boolean);
  if (!node || typeof node !== 'object' || !node.props) return;
  return node.props.accessibilityLabel === label ? node.props : find(node.props.children, label);
};
(async () => {
  assert.equal(handle.OUTLINE_PAGE_SIZE, 40);
  let tree = render();
  assert.deepEqual(requests, [], 'mount never fetches descendants');
  assert.equal(find(tree,'Open file vault/image.png').disabled, true);
  assert.equal(find(tree,'Open file not-vault/note.md'), undefined);
  find(tree, 'Expand folder vault/work').onPress();
  assert.deepEqual(requests, ['vault/work']);
  assert.equal(find(render(), 'Collapse folder vault/work').accessibilityState.busy, true);
  resolve({ entries: [row('vault/work/notes.md', false), row('vault/other/private.md', false), row('vault/work/deep/wrong.md', false)], complete: false });
  await new Promise(r => setImmediate(r));
  tree = render();
  assert.equal(find(tree, 'Open file vault/other/private.md'), undefined);
  assert.equal(find(tree, 'Open file vault/work/deep/wrong.md'), undefined);
  find(tree, 'Open file vault/work/notes.md').onPress();
  find(tree, 'Browse folder vault/work').onPress();
  find(tree, 'Collapse folder vault/work').onPress();
  assert.equal(find(render(), 'Open file vault/work/notes.md'), undefined);
  find(render(), 'Expand folder vault/work').onPress();
  assert.deepEqual(requests, ['vault/work'], 'reopening an expanded branch can use the current outline snapshot');
  assert.deepEqual(opened, [['file','vault/work/notes.md'],['folder','vault/work']]);
  console.log('PASS iOS archive outline: on-demand expansion, bounded children, scoped open, hidden non-text files, collapse and existing browse handoff');
})().catch(error => { console.error(error); process.exitCode = 1; });
