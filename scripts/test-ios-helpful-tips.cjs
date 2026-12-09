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
assert.equal(initial.length,16);
assert.equal(initial[0].scheduledFor,now+c);
assert.equal(initial.at(-1).scheduledFor,now+16*c);
const native = i => ({identifier:i.id,content:{data:{kind:'by_the_way',scheduledFor:i.scheduledFor}}});
const current=initial.slice(4).map(native);
const more=iosTipSchedule(now+4*c,current);
assert.equal(more.length,4);
assert.equal(more[0].scheduledFor,initial.at(-1).scheduledFor+c);
assert.equal(iosTipDate(current[0]),now+5*c);
assert.equal(iosTipSchedule(now,[{identifier:'legacy',content:{data:{kind:'by_the_way'}}}]).length,0);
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
  assert.equal((await svc.setIosHelpfulTipsEnabled(true)).scheduled,16);
  assert.equal(asks,1);
  assert.equal(opted,'true');
  let status=await svc.getIosHelpfulTipsStatus();
  assert.equal(status.nextAt,now+c);
  assert.equal(notices.size,17);
  assert.equal(await svc.sendIosHelpfulTipsTest(),true);
  assert.equal(asks,1);
  assert.equal((await svc.getIosHelpfulTipsStatus()).count,16);
  notices.delete('expert-ai.ios.helpful-tip.test');
  for(const row of initial.slice(0,4)) notices.delete(row.id);
  time+=4*c;
  await Promise.all([svc.refreshIosHelpfulTips(),svc.refreshIosHelpfulTips()]);
  assert.equal(notices.size,17);
  assert.ok(notices.has(initial[4].id),'existing next tip preserved');
  assert.equal((await svc.getIosHelpfulTipsStatus()).nextAt,now+5*c);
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
  assert.match(read('components/simple-chat-settings.tsx'),/Send local test alert/);
  console.log('PASS iOS Helpful Tips retained dates, 3h / 48h bounds, serialized rearming, explicit test and old tip migration.');
})().catch(e=>{console.error(e);process.exitCode=1;});
