const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const ts = require('typescript');
const read = (file) => fs.readFileSync(file, 'utf8');
const file = 'features/daily-notes/ios-check-in.ts';
function setup(platform='ios') {
  const exportsObj = {};
  const scheduled = new Map();
  const calls = { permission: 0, saves: 0 };
  let preference = null;
  const flags = { push: true, permission: true, schedule: true, storage: true };
  vm.runInNewContext(ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports: exportsObj,
    require: (name) => ({
      'expo-notifications': {
        SchedulableTriggerInputTypes: { DAILY: 'daily' },
        scheduleNotificationAsync: async (item) => {
          if (!flags.schedule) throw new Error('fixture failure');
          calls.saves++;
          scheduled.set(item.identifier, item);
          return item.identifier;
        },
        cancelScheduledNotificationAsync: async (id) => scheduled.delete(id),
        getAllScheduledNotificationsAsync: async () => Array.from(scheduled.values()),
      },
      'expo-secure-store': {
        getItemAsync: async () => preference,
        setItemAsync: async (_, value) => { if (!flags.storage) throw new Error('disk failure'); preference = value; },
      },
      'react-native': { Platform: { OS: platform } },
      '@/features/settings/store': { useAppSettingsStore: { getState: () => ({pushNotifications: flags.push}) } },
      '@/lib/notifications-service': { NotificationsService: {
        hasPermission: async () => flags.permission,
        requestPermission: async () => { calls.permission++; return flags.permission; },
        init: async () => {},
      } },
    })[name],
  });
  return { api: exportsObj, scheduled, calls, flags };
}
(async () => {
  const { api, scheduled, calls, flags } = setup();
  const on = { enabled:true, hour:23, minute:59 };
  const off = { ...on, enabled:false };
  assert.equal(api.parseCheckInTime('24', '00'), null);
  assert.equal(api.parseCheckInTime('9', '60'), null);
  assert.equal(api.parseCheckInTime('09', '03').minute,3);
  await api.reconcileIosCheckIn();
  assert.equal(calls.permission,0);
  assert.equal(scheduled.size,0);
  flags.permission = false;
  assert.equal((await api.saveIosCheckIn(on)).reason,'permission');
  assert.equal((await api.readIosCheckIn()).enabled,false);
  flags.permission = true;
  assert.equal((await api.saveIosCheckIn(on)).ok,true);
  assert.equal(scheduled.size,1);
  let entry = Array.from(scheduled.values())[0];
  assert.equal(entry.trigger.type,'daily');
  assert.equal(entry.trigger.hour,23);
  assert.equal(entry.trigger.minute,59);
  assert.equal(entry.content.data.kind,'daily_note_check_in');
  assert.equal(Object.keys(entry.content.data).length,1);
  await Promise.all([api.saveIosCheckIn({...on, minute:2}),api.saveIosCheckIn({...on,minute:3})]);
  assert.equal(scheduled.size,1);
  assert.equal(Array.from(scheduled.values())[0].trigger.minute,3);
  flags.schedule = false;
  assert.equal((await api.saveIosCheckIn({...on,minute:5})).reason,'schedule-failed');
  assert.equal((await api.readIosCheckIn()).minute,3);
  flags.schedule = true;
  flags.storage = false;
  assert.equal((await api.saveIosCheckIn({...on,minute:5})).reason,'schedule-failed');
  assert.equal(Array.from(scheduled.values())[0].trigger.minute,3);
  flags.storage = true;
  const explicitRequests = calls.permission;
  flags.push = false;
  await api.reconcileIosCheckIn();
  assert.equal(scheduled.size,0);
  assert.equal((await api.readIosCheckIn()).enabled,true);
  flags.push = true;
  await api.reconcileIosCheckIn();
  assert.equal(scheduled.size,1);
  await api.reconcileIosCheckIn();
  assert.equal(scheduled.size,1);
  assert.equal(calls.permission,explicitRequests);
  assert.equal((await api.saveIosCheckIn(off)).ok,true);
  assert.equal(scheduled.size,0);
  assert.equal((await api.readIosCheckIn()).enabled,false);
  assert.equal((await setup('android').api.saveIosCheckIn(on)).reason,'unsupported');
  assert.match(read('app/_layout.tsx'),/d.kind === DAILY_NOTE_CHECK_IN_KIND[\s\S]*?openDailyNoteCheckIn: '1'/);
  assert.match(read('app/simple-chat.tsx'),/openDailyNoteCheckIn !== '1'[^\n]+isLocked[^\n]+\n[\s\S]*?void openPlanner\('notes'\)/);
  assert.match(read('components/simple-chat-settings.tsx'),/Platform.OS === 'ios' \? <IosCheckInSettings/);
  console.log('PASS iOS daily native calendar request, local time, replace/restore, failures, no startup prompt, and safe note routing.');
})().catch(err=>{console.error(err);process.exitCode=1;});
