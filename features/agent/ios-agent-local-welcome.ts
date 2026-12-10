import * as SecureStore from 'expo-secure-store';

const KEY='expertai.ios.agent-local-welcome.v1';
const MAX_ACCOUNTS=100;
const marker='ios-agent-local-welcome:';
let serial:Promise<unknown>=Promise.resolve();

export const IOS_AGENT_LOCAL_WELCOME_TEXT =
  'Welcome to Expert AI Agent. What would you like to organize first?\n\n' +
  'Is this for research, a work project, or personal notes? Tell me what you collect and how you’d like to find it later. ' +
  'You can also open Archives to set up your own private knowledge library.';

type Conversation = {id:string; title:string; archiveId?:string; proactiveAt?:number; messages:unknown[]};
type Drafts = {getText:(key:string)=>string; getAttachments:(key:string)=>readonly unknown[]};
export function isFirstIosAgentLocalWelcomeEligible(saved: readonly Conversation[], openedFromResultOrArchive: boolean): boolean {
  if(openedFromResultOrArchive)return false;
  return !saved.length || (saved.length===1 && saved[0].title==='New chat' &&
    !saved[0].archiveId && !saved[0].proactiveAt && saved[0].messages.length===0);
}
export function hasIosAgentEntryDraft(drafts: Drafts, account: string, conversationId: string) {
  const keys=[`ios-agent:${account}:${conversationId}`,`ios-agent:${account}:new`,conversationId,'cloud-agent-new'];
  return keys.some(key=>!!drafts.getText(key).trim()||drafts.getAttachments(key).length>0);
}
export const iosAgentLocalWelcomeId=(conversationId:string)=>marker+conversationId;
export const isIosAgentLocalWelcome=(message:{id:string;localOnly?:boolean}|undefined)=>
  message?.localOnly===true&&message.id.startsWith(marker);

export function reserveFirstIosAgentLocalWelcome(account:string,stillEligible:()=>Promise<boolean>):Promise<boolean> {
  const key=account.trim().toLowerCase();
  const result=serial.then(async()=>{
    if(!key||key.length>254||!await stillEligible())return false;
    const raw=await SecureStore.getItemAsync(KEY);
    const stored:unknown=raw===null?[]:JSON.parse(raw);
    if(!Array.isArray(stored)||stored.length>=MAX_ACCOUNTS||stored.some(item=>typeof item!=='string')||
       stored.includes(key)||!await stillEligible())return false;
    await SecureStore.setItemAsync(KEY,JSON.stringify([...stored,key]));
    return true;
  });
  serial=result.catch(()=>{});
  return result.catch(()=>false);
}
