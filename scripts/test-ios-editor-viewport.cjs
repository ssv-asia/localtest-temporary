const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n');
function evaluate(path, imports) {
  const exports={};
  const code=ts.transpileModule(read(path),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  vm.runInNewContext(code,{exports,require:name=>{assert.ok(Object.hasOwn(imports,name),name);return imports[name];}});
  return exports;
}
const jsx=(type,props,key)=>({type,props,key});
const RN={Platform:{OS:'ios'},View:'View',FlatList:'FlatList',Pressable:'Pressable',Text:'Text',StyleSheet:{create:x=>x,hairlineWidth:1}};
const jsxRuntime={'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'}};
const hook={rootRef:{},measure(){},bottom:326,docked:true};
const viewport=evaluate('features/writing/editor-keyboard-viewport.tsx',{'react-native':RN,...jsxRuntime,'@/features/chat/ios-composer-inset':{useIosComposerInset:()=>hook}});
const props={safeBottom:34,children:'editor'};
function renderNative(){const v=viewport.EditorKeyboardViewport(props);return v.type(v.props);}
let node=renderNative();
assert.equal(node.props.style.at(-1).paddingBottom,334,'docked overlap only, plus independent visual gap');
assert.equal(node.props.onLayout,hook.measure);
assert.equal(node.props.children,'editor');
hook.bottom=34;hook.docked=false;
assert.equal(renderNative().props.style.at(-1).paddingBottom,34,'dismiss/split/floating does not stack an inset');
RN.Platform.OS='android';
assert.equal(viewport.EditorKeyboardViewport({...props,legacyBottom:11}).props.style.at(-1).paddingBottom,11);
const markdown=evaluate('features/daily-notes/note-markdown.tsx',{
  'react-native':RN,...jsxRuntime,react:{useMemo:cb=>cb(),Fragment:'Fragment'},
  '@expo/vector-icons':{Ionicons:'Ionicons'}, '@/constants/theme':{Fonts:{}},
});
const body=Array.from({length:800},(_,i)=>i===799?'- [ ] last task':'Line '+i).join('\n');
let updated;
node=markdown.NoteMarkdown({body,palette:{},virtualizedPadding:{padding:20},onToggleTask:v=>{updated=v;}});
assert.equal(node.type,'FlatList');
assert.equal(node.props.data.length,800,'keep every line, not a truncated excerpt');
const row=node.props.renderItem({item:node.props.data.at(-1),index:799});
assert.equal(row.type,'Pressable');
row.props.onPress();assert.ok(updated.endsWith('- [x] last task'));
const note=read('features/daily-notes/note-writer.tsx');
const archive=read('features/archives/document-editor-input.tsx');
const chat=read('app/simple-chat.tsx');
const planner=read('features/planner/planner-sheet.tsx');
assert.match(note,/<EditorKeyboardViewport[\s\S]+<EditorToolbar[\s\S]+<TextInput[\s\S]+scrollEnabled/);
assert.match(note,/onTouchStart=\{Platform.OS === 'ios' && applySel \? \(\) => setApplySel\(false\)/);
assert.match(archive,/onTouchStart=\{Platform.OS === 'ios' && selection \? \(\) => setSelection\(undefined\)/);
assert.doesNotMatch(note+archive,/on(?:Move|Start)ShouldSetResponder|setContentOffset|scrollTo\(/);
assert.match(chat,/<EditorKeyboardViewport[\s\S]+renderArchiveSave\(\)[\s\S]+ref=\{fullArchiveEditor\}/);
assert.match(chat,/function DocumentMarkdownPreview[\s\S]+<FlatList data=\{elements\}/);
assert.match(planner,/const keyboardHeight = Platform.OS === 'ios' \? iosKeyboard.bottom/);
assert.doesNotMatch(note,/KeyboardAvoidingView|keyboardWillShow/);
console.log('PASS iOS editor layout: measured docked/closed edges, stationary actions, native caret and gestures, virtualized long Notes with intact last checkbox, and native Archive entry wiring.');
