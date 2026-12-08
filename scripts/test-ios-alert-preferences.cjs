const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const read = p => fs.readFileSync(p, 'utf8');
const compile = (path, modules = {}) => {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(read(path), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
    {exports, require: name => { assert.ok(Object.hasOwn(modules,name), name); return modules[name]; }, console, Date});
  return exports;
};
(async () => {
  const now = Date.now();
  const future = {id:'next', prompt:'private', status:'pending', scheduledFor:now+300_000, reminderId:'legacy-due', jobId:'job-unchanged'};
  const bornOff = {id:'new', prompt:'private', status:'pending', scheduledFor:now+500_000};
  const past = {id:'past', prompt:'private', status:'pending', scheduledFor:now-500_000};
  const done = {id:'done', prompt:'private', status:'completed', scheduledFor:now+700_000};
  const tasks = [future, bornOff, past, done];
  const opts = { loaded:true, pushNotifications:true };
  const natives = new Map();
  const settings = new Map([['simple_chat_notifications_enabled','true']]);
  const files = new Map([['doc/scheduled_tasks.json',JSON.stringify(tasks)]]);
  const nativeStub = (id,kind) => natives.set(id,{identifier:id,content:{data:{kind}}});
  nativeStub('legacy-due','scheduled_task'); nativeStub('orphandue','scheduled_task');
  nativeStub('keep-result','agent_job_complete');
  let seq = 0, prompts = 0, removedJobs = 0, handler, permission = true, delay;
  const makePushPending = () => { let resolve; const promise = new Promise(r => {resolve=r;}); return {promise,resolve}; };
  const expo = {
    getPermissionsAsync:async () => ({status:permission?'granted':'denied',canAskAgain:true}),
    requestPermissionsAsync:async () => {prompts++; return {status:'granted'};},
    setNotificationHandler: h => {handler = h;},
    addPushTokenListener: () => ({}),
    getExpoPushTokenAsync:async () => delay?.promise || {data:'ExpoPushToken[test]'},
    getAllScheduledNotificationsAsync:async()=>Array.from(natives.values()),
    cancelScheduledNotificationAsync:async id=>{natives.delete(id);},
    scheduleNotificationAsync:async q=> {const id=q.identifier??'generated-'+(++seq); natives.set(id,{...q,identifier:id});return id;},
    SchedulableTriggerInputTypes:{DATE:'date',DAILY:'daily'},
  };
  const common = {
    'react-native':{Platform:{OS:'ios'}},
    'expo-notifications':expo,
    'expo-secure-store':{getItemAsync:async k=>settings.get(k)??null, setItemAsync:async(k,v)=>settings.set(k,v)},
    '@/features/settings/store':{useAppSettingsStore:{getState:()=>opts}},
  };
  const service = compile('lib/notifications-service.ts',{...common,'expo-constants':{default:{expoConfig:{extra:{eas:{projectId:'fixture'}}}}},'./ios-helpful-tip-plan':compile('lib/ios-helpful-tip-plan.ts')});
  common['@/lib/notifications-service']=service;
  const notes=compile('features/daily-notes/ios-check-in.ts',common);
  const store=compile('features/scheduled-tasks/store.ts',{...common,
    zustand:{create: fn=>{let data; data=fn(v=>{data={...data,...v};},()=>data); return {getState:()=>data};}},
    'expo-file-system/legacy':{documentDirectory:'doc/',getInfoAsync:async p=>({exists:files.has(p)}),readAsStringAsync:async p=>files.get(p),writeAsStringAsync:async(p,v)=>files.set(p,v),deleteAsync:async p=>files.delete(p),copyAsync:async({from,to})=>files.set(to,files.get(from)),moveAsync:async({from,to})=>{files.set(to,files.get(from));files.delete(from);}},
    '@/lib/chat-jobs':{cancelChatJob:async()=>{removedJobs++;}},
    '@/lib/auth':{getSession:async()=>null,getActiveToken:async()=>null}
  }).useScheduledTasksStore;
  const {reconcileIosLocalAlerts:reconcile}=compile('features/scheduled-tasks/ios-local-alerts.ts',{...common,'@/features/daily-notes/ios-check-in':notes,'./store':{useScheduledTasksStore:store}});
  const {NotificationsService:svc}=service;
  const select = kind => [...natives.values()].filter(x=>x.content.data.kind===kind);
  await svc.init();
  await store.getState().load();
  assert.equal((await notes.saveIosCheckIn({enabled:true,hour:7,minute:43})).ok,true);
  await reconcile();
  assert.equal(select('scheduled_task').length,3); // two eligible tasks + an older orphan
  assert.equal(select('daily_note_check_in').length,1);
  assert.ok(select('by_the_way').length>=1);
  const before = store.getState().tasks.map(t=>[t.id,t.status,t.jobId,t.scheduledFor]);
  delay=makePushPending();
  const started=svc.getPushToken();
  await new Promise(resolve=>setImmediate(resolve));
  opts.pushNotifications=false;
  delay.resolve({data:'ExpoPushToken[test]'});
  assert.equal(await started,undefined);
  await Promise.all([reconcile(),reconcile()]);
  assert.deepEqual([...natives.keys()],['keep-result']);
  assert.equal(removedJobs,0);
  assert.deepEqual(store.getState().tasks.map(t=>[t.id,t.status,t.jobId,t.scheduledFor]),before);
  assert.equal((await handler.handleNotification()).shouldShowBanner,false);
  assert.equal(await svc.scheduleTaskReminder('while-off','',now+500_000),null);
  assert.equal(await svc.getPushToken(),undefined);
  assert.equal((await notes.readIosCheckIn()).enabled,true);
  assert.equal(settings.get('simple_chat_notifications_enabled'),'true');
  opts.pushNotifications=true;
  permission=false;
  await reconcile();
  assert.deepEqual([...natives.keys()],['keep-result']);
  permission=true;
  await Promise.all([reconcile(),reconcile()]);
  assert.equal(select('scheduled_task').length,2);
  assert.deepEqual(select('scheduled_task').map(q=>q.content.data.taskId).sort(),['new','next']);
  assert.equal(select('daily_note_check_in')[0].trigger.minute,43);
  assert.equal((await handler.handleNotification()).shouldShowBanner,true);
  assert.equal(prompts,0,'passive reconciliation must not request permission');
  assert.match(read('app/(app)/settings.tsx'),/await update\(\{ pushNotifications: enabled \}\);[\s\S]*?await reconcileIosLocalAlerts\(\)/);
  assert.match(read('app/(app)/settings.tsx'),/An already scheduled result may still arrive/);
  assert.match(read('app/_layout.tsx'),/state === 'active'[\s\S]*?reconcileIosLocalAlerts/);
  assert.match(read('features/scheduled-tasks/components/scheduled-tasks-sheet.tsx'),/await reconcileIosLocalAlerts\(\)/);
  console.log('PASS: iOS local switch cancels owned alarms, preserves jobs and choices, and restores only eligible future reminders without prompts.');
})().catch(err=>{console.error(err);process.exitCode=1;});
