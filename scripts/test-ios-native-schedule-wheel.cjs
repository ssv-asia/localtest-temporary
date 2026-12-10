const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const assert = require('node:assert/strict');
const source = fs.readFileSync('features/scheduled-tasks/components/schedule-time-wheel.tsx','utf8');
const js = ts.transpileModule(source, {fileName:'schedule-time-wheel.tsx', reportDiagnostics:true,
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}});
assert.ok(!js.diagnostics.length,'wheel TSX syntax');
const node = (type, props) => ({type,props});
function mount(props) {
  const changes=[], offsets=[], cleanups=[];
  const timers=new Map();
  let timerId=0;
  const exports={};
  vm.runInNewContext(js.outputText,{exports, setTimeout:fn=>{timers.set(++timerId,fn);return timerId},clearTimeout:id=>timers.delete(id),
    require:name=>({
      'react/jsx-runtime':{jsx:node,jsxs:node},react:{
        useEffect:cb=>{const f=cb();if(f)cleanups.push(f);},useMemo:fn=>fn(),useState:x=>[x,()=>{}],useRef:x=>({current:x}),
      },
      'react-native':{Platform:{OS:'ios'},ScrollView:'NativeScrollView',View:'View',Pressable:'Button',Text:'Text',
        StyleSheet:{create:x=>x,hairlineWidth:1},PanResponder:{create(){throw Error('iOS wheel must not use JS PanResponder');}}},
      '@expo/vector-icons':{Ionicons:'Icon'},'@/constants/theme':{Fonts:{}},
    })[name],
  });
  const branch=exports.ScheduleTimeWheel({...props,onChange:n=>changes.push(n)});
  const [dec,adjust,inc]=branch.type(branch.props).props.children;
  const [view,indicator]=adjust.props.children;
  view.props.ref.current={scrollTo:coords=>offsets.push(coords)};
  const tick=()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn();}};
  return {changes,offsets,dec:dec.props,inc:inc.props,adjust:adjust.props,view,indicator,tick,cleanups};
}
const y=(offset,target)=>({nativeEvent:{contentOffset:{x:0,y:offset},...(target==null?{}:{targetContentOffset:{x:0,y:target}})}});
const hour=mount({label:'Hour',min:1,max:12,value:12});
assert.equal(hour.view.type,'NativeScrollView');
assert.equal(hour.view.props.snapToInterval,30);
assert.equal(hour.view.props.contentOffset.y,23*30);
assert.equal(hour.indicator.props.pointerEvents,'none');
hour.view.props.onScrollBeginDrag();
hour.view.props.onScroll(y(24*30));
assert.deepEqual(hour.changes,[],'native drag previews first');
hour.view.props.onScrollEndDrag(y(720,720));
hour.tick();
assert.deepEqual(hour.changes,[1],'slow drag snaps across hour wrap');
assert.deepEqual(JSON.parse(JSON.stringify(hour.offsets)),[{y:12*30,animated:false}]);
hour.view.props.onMomentumScrollEnd(y(720));
assert.deepEqual(hour.changes,[1],'late momenta never double-commit');
const minute=mount({label:'Minute',min:0,max:59,value:59});
assert.equal(minute.view.props.children.length,180,'three finite loops');
minute.view.props.onScrollBeginDrag();
minute.view.props.onScrollEndDrag(y(120*30,122*30));
minute.view.props.onMomentumScrollBegin();
minute.tick();
assert.deepEqual(minute.changes,[],'a fling waits for native momentum to settle');
minute.view.props.onMomentumScrollEnd(y(122*30));
assert.deepEqual(minute.changes,[2],'fling commits the exact minute under the indicator');
minute.inc.onPress();
minute.inc.onPress();
minute.adjust.onAccessibilityAction({nativeEvent:{actionName:'decrement'}});
assert.deepEqual(minute.changes,[2,3,4,3],'repeated arrows and VoiceOver each update one minute');
minute.view.props.onScrollBeginDrag();
minute.view.props.onScrollEndDrag(y(60*30));
minute.dec.onPress();
minute.tick();
assert.deepEqual(minute.changes,[2,3,4,3,2],'an arrow supersedes a pending drag callback');
minute.view.props.onScrollBeginDrag();
minute.view.props.onScrollEndDrag(y(59*30));
minute.cleanups.forEach(f=>f());
minute.tick();
assert.deepEqual(minute.changes,[2,3,4,3,2],'closing the picker cancels uncommitted movement');
console.log('PASS native iOS schedule wheels: slow drag, fling, wrap, precise minutes, accessible arrows, and cancellation');
