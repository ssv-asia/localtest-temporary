const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const assert = require('node:assert/strict');
const wheel = fs.readFileSync('features/scheduled-tasks/components/schedule-time-wheel.tsx', 'utf8');
const sheet = fs.readFileSync('features/scheduled-tasks/components/schedule-task-sheet.tsx', 'utf8');
function mount(props) {
  let animationCount = 0;
  let start;
  const out = {};
  const ctor = { Value: class { setValue() {} stopAnimation() {} }, timing: () => ({ start: () => animationCount++ }), View: 'AnimatedView' };
  const hooks = {
    useEffect: cb => cb(),
    useMemo: cb => cb(),
    useState: val => [val, () => {}],
    useRef: val => ({ current: val }),
  };
  const rn = {
    PanResponder: { create: c => ({ panHandlers: c }) },
    Animated: ctor, Easing: { out: fn => fn, cubic: () => {} }, Platform: { OS: 'android' },
    View: 'View', Text: 'Text', Pressable: 'Pressable',
    StyleSheet: { create: s => s, hairlineWidth: 1 },
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => true,
      addEventListener: (_, cb) => { start = cb; return { remove() {} }; },
    },
  };
  const node = (type, props) => ({ type, props });
  const mods = {
    react: hooks, 'react/jsx-runtime': { jsx: node, jsxs: node }, 'react-native': rn,
    '@expo/vector-icons': { Ionicons: 'Ionicons' }, '@/constants/theme': { Fonts: {} },
  };
  const { outputText } = ts.transpileModule(wheel, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } });
  vm.runInNewContext(outputText, { exports: out, require: name => mods[name] });
  const component = out.ScheduleTimeWheel(props);
  const nodes = component.type(component.props).props.children;
  return { previous: nodes[0].props, wheel: nodes[1].props, next: nodes[2].props, motion: start, animations: () => animationCount };
}
const hour = [];
const minute = [];
const h = mount({ label: 'Hour', value: 12, min: 1, max: 12, onChange: n => hour.push(n) });
const m = mount({ label: 'Minute', value: 59, min: 0, max: 59, onChange: n => minute.push(n) });
const gesture = (dy, dx = 0, numberActiveTouches = 1) => ({ dy, dx, numberActiveTouches });
assert.equal(h.wheel.onMoveShouldSetPanResponderCapture(null, gesture(6)), false);
assert.equal(h.wheel.onMoveShouldSetPanResponderCapture(null, gesture(21, 30)), false);
assert.equal(h.wheel.onMoveShouldSetPanResponderCapture(null, gesture(-30, 2, 2)), false);
assert.equal(h.wheel.onMoveShouldSetPanResponderCapture(null, gesture(-34, 3)), true);
h.wheel.onPanResponderGrant();
h.wheel.onPanResponderMove(null, gesture(-31));
assert.deepEqual(hour, [], 'drag only previews');
h.wheel.onPanResponderRelease(null, gesture(-31));
assert.deepEqual(hour, [1], 'positive wrap on release');
h.wheel.onPanResponderGrant();
h.wheel.onPanResponderRelease(null, gesture(14));
assert.deepEqual(hour, [1], 'small accepted drag does not step');
h.wheel.onPanResponderGrant();
h.wheel.onPanResponderMove(null, gesture(75));
h.wheel.onPanResponderTerminate();
assert.deepEqual(hour, [1], 'interrupt does not step');
m.wheel.onPanResponderGrant();
m.wheel.onPanResponderRelease(null, gesture(-91));
assert.deepEqual(minute, [2], 'three single-minute slots, including wrap');
m.next.onPress();
m.previous.onPress();
m.wheel.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
m.wheel.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } });
assert.deepEqual(minute, [2, 0, 58, 0, 58], 'tap and accessibility changes are single-minute');
assert.equal(m.wheel.accessibilityValue.max, 59);
assert.equal(m.animations(), 0, 'Reduce Motion is conservative by default');
m.motion(false);
m.wheel.onPanResponderGrant();
m.wheel.onPanResponderRelease(null, gesture(30));
assert.equal(m.animations(), 1, 'normal motion eases to slot');
assert.match(sheet, /label="Hour" min=\{1\} max=\{12\}/);
assert.match(sheet, /label="Minute" min=\{0\} max=\{59\}/);
assert.match(sheet, /onPress=\{handleConfirm\}/);
assert.match(sheet, /const canSchedule = prompt\.trim\(\)\.length > 0 && !!effectiveTime && effectiveTime\.getTime\(\) > Date\.now\(\)/);
const confirm = sheet.indexOf('const handleConfirm =');
const endConfirm = sheet.indexOf('const inputBg', confirm);
assert(confirm >= 0 && endConfirm > confirm);
assert.match(sheet.slice(confirm, endConfirm), /\bonSchedule\(/);
assert(!/\bonSchedule\(/.test(sheet.slice(0, confirm) + sheet.slice(endConfirm)), 'only confirm schedules');
console.log('PASS custom scheduler swipe, snapping, minute precision, accessible arrows, Reduce Motion and explicit submit');
