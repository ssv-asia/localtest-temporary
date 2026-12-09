const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const read = file => fs.readFileSync(file,'utf8');
const evaluate = (file, context) => {
  const exportsObj = {};
  vm.runInNewContext(ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:exportsObj,...context});
  return exportsObj;
};
const planner = evaluate('lib/ios-helpful-tip-plan.ts', {});
const { iosTipSchedule, IOS_TIP_CADENCE_MS:c, iosTipDate } = planner;
const now=1_700_000_000_000;
const initial=iosTipSchedule(now,[]);
assert.equal(initial.length,4);
assert.equal(new Date(initial[0].scheduledFor).getHours(),17);
assert.equal(new Date(initial.at(-1).scheduledFor).getHours(),17);
const native = i => ({identifier:i.id,content:{data:{kind:'by_the_way',scheduledFor:i.scheduledFor}}});
const current=initial.slice(1).map(native);
const more=iosTipSchedule(initial[0].scheduledFor+1,current);
assert.equal(more.length,1);
assert.equal(new Date(more[0].scheduledFor).getHours(),17);
assert.equal(iosTipDate(current[0]),initial[1].scheduledFor);
assert.equal(iosTipSchedule(now,[{identifier:'legacy',content:{data:{kind:'by_the_way'}}}]).length,3);
assert.equal(iosTipSchedule(now,Array.from({length:47},(_,id)=>({identifier:String(id),content:{data:{kind:'scheduled_task'}}}))).length,1);
let permission=false, master=true, opted='false', time=now, asks=0;
const notices=new Map();
const modules={
  'react-native':{Platform:{OS:'ios'}},
  'expo-notifications':{
    getPermissionsAsync: async()=>({status:permission?'granted':'denied',canAskAgain:true}),
    requestPermissionsAsync: async()=>{asks++;permission=true;return {status:'granted'}},
    getAllScheduledNotificationsAsync: async()=>[...notices.values()],
    scheduleNotificationAsync: async input=>{notices.set(input.identifier,input);return input.identifier},
    cancelScheduledNotificationAsync: async id=>{notices.delete(id)},
    SchedulableTriggerInputTypes:{DATE:'date',TIME_INTERVAL:'timeInterval'},
  },
  'expo-secure-store':{getItemAsync:async()=>opted,setItemAsync:async(_,v)=>{opted=v}},
  '@/features/settings/store':{useAppSettingsStore:{getState:()=>({pushNotifications:master})}},
  './ios-helpful-tip-plan':planner,
};
class FakeDate extends Date { static now(){return time;} }
const { NotificationsService: svc }=evaluate('lib/notifications-service.ts',{require:n=>modules[n],Date:FakeDate,console});
(async()=>{
  notices.set('user-task',{identifier:'user-task',content:{data:{kind:'scheduled_task'}}});
  await svc.refreshIosHelpfulTips();
  assert.equal(asks,0);
  assert.equal(await svc.sendIosHelpfulTipsTest(),false);
  assert.equal(asks,0);
  notices.set('old-tip', {identifier:'old-tip',content:{data:{kind:'by_the_way'}}});
  assert.equal((await svc.setIosHelpfulTipsEnabled(true)).scheduled,4);
  assert.ok(!notices.has('old-tip'));
  assert.equal(asks,1);
  assert.equal(opted,'true');
  assert.ok([...notices.values()].some(row => row.content.data?.destination === 'daily_note'));
  let status=await svc.getIosHelpfulTipsStatus();
  assert.equal(status.nextAt,initial[0].scheduledFor);
  assert.equal(notices.size,5);
  assert.equal(await svc.sendIosHelpfulTipsTest(),true);
  assert.equal(asks,1);
  assert.equal((await svc.getIosHelpfulTipsStatus()).count,4);
  notices.delete('expert-ai.ios.helpful-tip.test');
  for(const row of initial.slice(0,1)) notices.delete(row.id);
  time=initial[0].scheduledFor+1;
  await Promise.all([svc.refreshIosHelpfulTips(),svc.refreshIosHelpfulTips()]);
  assert.equal(notices.size,5);
  assert.ok(notices.has(initial[1].id),'existing next tip preserved');
  assert.equal((await svc.getIosHelpfulTipsStatus()).nextAt,initial[1].scheduledFor);
  assert.equal(asks,1);
  master=false;
  await svc.refreshIosHelpfulTips();
  assert.equal(notices.size,1);
  assert.equal(opted,'true','paused master does not erase opt-in');
  master=true;
  permission=false;
  await svc.refreshIosHelpfulTips();
  assert.equal(notices.size,1);
  assert.equal(asks,1,'passive rearm never asks');
  await svc.setIosHelpfulTipsEnabled(false);
  assert.equal(opted,'false');
  assert.ok(notices.has('user-task'));
  assert.match(read('app/_layout.tsx'),/AppState\.addEventListener[\s\S]*?reconcileIosLocalAlerts/);
  assert.doesNotMatch(read('components/simple-chat-settings.tsx'),/Send local test alert/);
  console.log('PASS iOS Helpful Tips retained dates, daytime / four-alert bounds, serialized rearming, explicit test and old tip migration.');
})().catch(e=>{console.error(e);process.exitCode=1;});
