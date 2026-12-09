const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const src = fs.readFileSync(path.join(__dirname, '../features/scheduled-tasks/components/schedule-task-sheet.tsx'), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText;

(async () => {
  for (const os of ['ios', 'android']) {
    const state = [];
    let cursor, initialized = false, dismissed = 0, closed = 0;
    const scheduled = [];
    const jsx = (type, props) => ({ type, props });
    const React = {
      useState(value) {
        const i = cursor++;
        if (!(i in state)) state[i] = value;
        return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
      },
      useEffect(effect) { if (!initialized) effect(); },
      useMemo(fn) { return fn(); },
    };
    const rn = {
      Keyboard: { dismiss() { dismissed++; } },
      Platform: { OS: os },
      StyleSheet: { create: x => x, absoluteFill: {} },
      useWindowDimensions: () => ({ height: 700 }),
      ...Object.fromEntries(['KeyboardAvoidingView', 'Modal', 'Pressable', 'ScrollView', 'Text', 'TextInput', 'View'].map(n => [n, n])),
    };
    const context = { exports: {}, require: key => ({
      'react': React,
      'react/jsx-runtime': { jsx, jsxs: jsx },
      'react-native': rn,
      '@expo/vector-icons': { Ionicons: 'Icon' },
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 16 }) },
      '@/constants/theme': { Fonts: {} },
      './schedule-time-wheel': { ScheduleTimeWheel: 'Wheel' },
    })[key] };
    vm.runInNewContext(js, context);
    function render() {
      cursor = 0;
      const tree = context.exports.ScheduleTaskSheet({
        visible: true, isDark: false, colors: {},
        onClose: () => closed++,
        onSchedule: (...args) => scheduled.push(args),
      });
      initialized = true;
      return tree;
    }
    function entries(node, ancestors = []) {
      if (Array.isArray(node)) return node.flatMap(child => entries(child, ancestors));
      if (!node || typeof node !== 'object') return [];
      return [{ node, ancestors }, ...entries(node.props.children, [...ancestors, node.type])];
    }
    function get(tree, test) {
      const entry = entries(tree).find(test);
      assert.ok(entry, 'expected UI node');
      return entry.node;
    }
    function label(root, text) {
      return get(root, ({ node }) => node.type === 'Pressable' &&
        (node.props.accessibilityLabel === text || entries(node).some(({ node: child }) => child.type === 'Text' && typeof child.props.children === 'string' && child.props.children.startsWith(text))));
    }
    let tree = render();
    get(tree, ({ node }) => node.type === 'TextInput').props.onChangeText('Example task');
    tree = render();
    label(tree, 'Custom').props.onPress();
    tree = render();
    assert.equal(dismissed, 1);
    assert(!entries(tree).some(({ node }) => node.type === 'TextInput'), 'picker cannot reopen the prompt keyboard');
    assert.equal(get(tree, ({ node }) => node.type === 'KeyboardAvoidingView').props.enabled, false);
    const wheels = entries(tree).filter(({ node }) => node.type === 'Wheel');
    assert.equal(wheels.length, 2);
    assert(wheels.every(({ ancestors }) => !ancestors.includes('ScrollView') && !ancestors.includes('Pressable')), 'no form scroll or backdrop press ancestor can intercept');
    tree.props.onRequestClose();
    tree = render();
    assert.equal(closed, 0);
    assert.equal(get(tree, ({ node }) => node.type === 'TextInput').props.value, 'Example task');
    assert.equal(label(tree, 'Schedule').props.disabled, true, 'back does not accept a draft time');
    label(tree, 'Custom').props.onPress();
    tree = render();
    label(tree, 'Tomorrow').props.onPress();
    tree = render();
    get(tree, ({ node }) => node.props.testID === 'schedule-use-custom-time').props.onPress();
    tree = render();
    assert.equal(scheduled.length, 0, 'choosing a time does not schedule');
    assert.equal(label(tree, 'Schedule').props.disabled, false);
    await label(tree, 'Schedule').props.onPress();
    assert.equal(scheduled.length, 1);
    assert.equal(scheduled[0][0], 'Example task');
    assert(scheduled[0][1] > Date.now());
  }
  console.log('PASS isolated scheduler picker on iOS and Android: dismiss keyboard, no nested scroll, back, explicit time and task confirmation');
})().catch(error => { console.error(error); process.exitCode = 1; });
