const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const planner = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/ios-helpful-tip-plan.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:planner});

function loadService(platform) {
  let permission = 'undetermined';
  let optIn = null;
  const state = { requests: 0, scheduled: [], cancelled: [] };
  const expo = {
    getPermissionsAsync: async () => ({status: permission, canAskAgain: permission !== 'denied'}),
    requestPermissionsAsync: async () => { state.requests++; permission = 'granted'; return {status: permission}; },
    setNotificationHandler: () => {}, addPushTokenListener: () => ({}),
    setNotificationChannelAsync: async () => {},
    getExpoPushTokenAsync: async () => ({data:'ExpoPushToken[fixture]'}),
    getAllScheduledNotificationsAsync: async () => [...state.scheduled],
    scheduleNotificationAsync: async (item) => { const identifier = item.identifier ?? String(state.scheduled.length + 1); state.scheduled.push({...item, identifier}); return identifier; },
    cancelScheduledNotificationAsync: async (id) => { state.cancelled.push(id); state.scheduled = state.scheduled.filter(n => n.identifier !== id); },
    SchedulableTriggerInputTypes: { DATE:'date', TIME_INTERVAL:'interval' },
    AndroidImportance: {HIGH:'high'}, AndroidNotificationVisibility:{PUBLIC:'public'},
  };
  const exportsObj = {};
  const modules = {
    'expo-notifications':expo, './ios-helpful-tip-plan':planner, 'react-native':{Platform:{OS:platform}},
    'expo-constants':{default:{expoConfig:{extra:{eas:{projectId:'test-project'}}}}},
    'expo-secure-store':{getItemAsync:async () => optIn},
    '@/features/settings/store':{useAppSettingsStore:{getState:() => ({pushNotifications:true})}},
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/notifications-service.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
    {exports:exportsObj, require:(name) => { assert.ok(Object.hasOwn(modules, name), name); return modules[name]; }, console, Date});
  return { svc:exportsObj.NotificationsService, state, setPermission:(p)=>{permission=p;}, setOptIn:(v)=>{optIn=v;} };
}
(async () => {
  const f = loadService('ios');
  const when = Date.now()+60_000;
  await f.svc.init();
  await f.svc.refreshIosHelpfulTips();
  assert.equal(await f.svc.getPushToken(), undefined);
  assert.equal(await f.svc.scheduleTaskReminder('a','private',when),null);
  assert.equal((await f.svc.scheduleByTheWayNotificationsWithResult(true)).reason,'permission-denied');
  assert.equal(f.state.requests,0);
  assert.equal(f.state.scheduled.length,0);
  assert.equal(await f.svc.requestPermission(), true); // explicit button only
  assert.equal(f.state.requests,1);
  assert.equal(await f.svc.getPushToken(), 'ExpoPushToken[fixture]');
  const reminder = await f.svc.scheduleTaskReminder('a','private',when);
  const before = f.state.scheduled.length;
  await f.svc.refreshIosHelpfulTips();
  assert.equal(f.state.scheduled.length,before,'permission alone is not opt-in for tips');
  f.setOptIn('true');
  await f.svc.refreshIosHelpfulTips();
  assert.deepEqual(f.state.scheduled.filter(planner.isHelpfulTip).length, 4, 'opt-in schedules four tips, not the legacy 16'); assert.ok(f.state.scheduled.some(item => item.identifier === reminder), 'tips preserve the user reminder');
  f.setOptIn('false');
  await f.svc.refreshIosHelpfulTips();
  assert.deepEqual(f.state.scheduled.map(i=>i.identifier),[reminder]);
  assert.equal(f.state.requests,1);
  const android = loadService('android');
  await android.svc.init();
  assert.equal(android.state.requests,1,'unchanged Android startup');
  const source = (p) => fs.readFileSync(p,'utf8');
  assert.match(source('app/_layout.tsx'),/reconcileIosLocalAlerts\(\)/);
  assert.doesNotMatch(source('app/simple-chat.tsx'),/NotificationsService\.requestPermission\(\)/);
  assert.match(source('features/scheduled-tasks/components/scheduled-tasks-sheet.tsx'),/onPress=\{\(\) => \{ void enableTaskAlerts\(\)/);
  assert.match(source('features/servers/components/qr-scanner/scan-panel.native.tsx'),/if \(Platform.OS === 'ios' \|\| !permission/);
  assert.match(source('features/scheduled-tasks/store.ts'),/restoreMissingReminders: async[\s\S]*?NotificationsService\.hasPermission\(\)/);
  console.log('PASS iOS passive startup, reminders, and push lookup; explicit authorization; tips opt-in; unchanged Android request path.');
})().catch((err)=>{console.error(err); process.exitCode=1;});
