const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname,'../features/workspace/components/prompt-input');
const toolbar=fs.readFileSync(path.join(root,'toolbar.tsx'),'utf8');
const composer=fs.readFileSync(path.join(root,'index.tsx'),'utf8');
const condition=toolbar.match(/const useWideModelPopover = ([^;]+);/);
assert.ok(condition);
const usePopover=new Function('Platform','isWideScreen','isGateway','return '+condition[1]);
assert.equal(usePopover({OS:'ios'},true,true),false, 'iPad Cloud uses independent native sheet');
assert.equal(usePopover({OS:'ios'},false,true),false, 'iPhone Cloud retains existing native sheet');
assert.equal(usePopover({OS:'ios'},true,false),true, 'paired iPad keeps its popover');
assert.equal(usePopover({OS:'android'},true,true),true, 'wide Android not changed');
assert.equal(usePopover({OS:'web'},true,true),true, 'desktop not changed');
assert.match(toolbar,/if \(useWideModelPopover\) toggleDropdown\('model'\);\s*else onOpenMobileSheet\('model'\);/);
assert.match(toolbar,/if \(!useWideModelPopover\) onOpenMobileSheet\('model'\);/);
assert.match(toolbar,/\{useWideModelPopover && activeDropdown === 'model'/);
assert.match(composer,/onOpenMobileSheet=\{setMobileSheet\}/);
assert.match(composer,/compactCloudControls \? null : <View[\s\S]*?<\/Toolbar>|compactCloudControls \? null : <View[\s\S]*?<\/View>\}\s*\{sessionReady && mobileSheet === "model" &&/);
assert.match(composer,/\{sessionReady && mobileSheet === "model" && \(\s*<MobileModelSheet visible/);
console.log('PASS model chooser routes iPad/iPhone Cloud to a sheet independent from the keyboard-switched toolbar; paired and desktop unchanged');

const ts = require('typescript');
const modalSource = fs.readFileSync(path.join(root, 'mobile-model-sheet.tsx'), 'utf8');
const transpiled = ts.transpileModule(modalSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}});
function renderSheet(os, source) {
  const effects=[], values=[], animations=[], calls=[];
  const create=(type,props)=>({type,props});
  const rn={Platform:{OS:os},StyleSheet:{create:value=>value},Animated:{
    Value:function(n){this.initial=n;values.push(n);},
    timing:(_,cfg)=>{animations.push(['timing',cfg.duration]);return{};},
    spring:()=>{animations.push(['spring']);return{};},
    parallel:()=>({start:()=>calls.push('animation')}),
    View:'AnimatedView',
  }};
  for(const kind of ['ActivityIndicator','Modal','Pressable','ScrollView','Text','TextInput','View']) rn[kind]=kind;
  const modules={
    react:{memo:f=>f,useRef:current=>({current}),useState:initial=>[initial,()=>{}],useEffect:f=>effects.push(f)},
    'react/jsx-runtime':{jsx:create,jsxs:create},
    'react-native':rn,
    'lucide-react-native':{Check:'Check',X:'X'},
    '@/constants/theme':{Fonts:{}},
    './model-search':{matchesModelSearch:()=>true},
    './use-theme-colors':{usePromptTheme:()=>({})},
    './provider-icons':{ProviderIcon:'ProviderIcon'},
    '@/features/auth/store':{},
    '@/features/agent/model-preference':{},
  };
  const module={exports:{}};
  new Function('require','module','exports',transpiled.outputText)(id=>{
    assert.ok(Object.hasOwn(modules,id),id);return modules[id];
  },module,module.exports);
  const tree=module.exports.MobileModelSheet({visible:true,config:{source,models:[
    {id:'openrouter/unlimited',name:'Expert AI',provider:'Expert AI'},
  ],reload:()=>{calls.push('catalog');return new Promise(()=>{});}},onClose:()=>{}});
  effects.forEach(run=>run());
  return {tree,values,animations,calls};
}
const iosCloud=renderSheet('ios','gateway');
assert.equal(iosCloud.tree.type,'Modal');assert.equal(iosCloud.tree.props.visible,true);
assert.match(JSON.stringify(iosCloud.tree),/Select Model/);
assert.match(JSON.stringify(iosCloud.tree),/Expert AI/);
assert.deepEqual(iosCloud.values,[0,1], 'modal is positioned onscreen with dimmer in the initial image');
assert.deepEqual(iosCloud.animations,[], 'no entrance animation must complete');
assert.deepEqual(iosCloud.calls,['catalog'], 'account verification remains active, but does not delay presentation');
for(const [os,source] of [['ios','paired'],['android','gateway'],['web','gateway']]) {
  const legacy=renderSheet(os,source);
  assert.deepEqual(legacy.values,[300,0]);
  assert.deepEqual(legacy.animations,[['timing',250],['spring']]);
}
console.log('PASS actual native model sheet first-frame, unresolved account fetch and neighboring platform contracts');
