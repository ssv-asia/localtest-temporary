import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { emitCloudArchivesChanged } from './cloud-agent-controls';
import {
  ARCHIVE_EXPORT_MAX_BYTES, archiveExportPath, archiveExportSize, listArchiveExportFolders, listOwnedArchiveExportDestinations,
  saveOwnedArchiveExport, verifyOwnedArchiveExport, type ArchiveExportDestination, type ArchiveExportDraft,
} from './archive-export';

type Colors = {text:string; textSecondary:string; tint:string};
export function ArchiveExportPicker({token,draft,colors,isCurrent,onBack}:{
  token:string; draft:ArchiveExportDraft; colors:Colors; isCurrent:()=>Promise<boolean>; onBack:()=>void;
}) {
  const [catalog,setCatalog]=useState<{supported:boolean;archives:ArchiveExportDestination[]}|null>(null);
  const [archive,setArchive]=useState<ArchiveExportDestination|null>(null);
  const [folder,setFolder]=useState('');
  const [selectors,setSelectors]=useState<{folders:string[];nextOffset:number|null}|null>(null);
  const [filename,setFilename]=useState(draft.filename);
  const [phase,setPhase]=useState<'choose'|'review'|'unverified'|'verified'>('choose');
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const alive=useRef(true);
  const working=useRef(false);
  const operation=useRef<AbortController|null>(null);
  const path=archiveExportPath(folder,filename.trim());
  const tooLarge=archiveExportSize(draft.markdown)>ARCHIVE_EXPORT_MAX_BYTES;
  const current=async()=>alive.current && await isCurrent().catch(()=>false);
  useEffect(()=>{
    alive.current=true;
    return ()=>{alive.current=false;operation.current?.abort();};
  },[]);

  async function loadCatalog(){
    if(working.current||tooLarge)return;
    working.current=true;setBusy(true);setStatus('');
    const op=new AbortController();operation.current=op;
    try{
      if(!await current())return;
      const result=await listOwnedArchiveExportDestinations(token,op.signal);
      if(await current())setCatalog(result);
    }catch{if(alive.current)setStatus('Could not verify your private archives. Try again.');}
    finally{working.current=false;if(alive.current)setBusy(false);}
  }
  async function navigate(next:ArchiveExportDestination, target:string, offset=0){
    if(working.current)return;
    working.current=true;setBusy(true);setStatus('');
    if(offset===0)setSelectors(null);
    try {
      if(!await current())return;
      const page=await listArchiveExportFolders(token,next,target,offset);
      if(!await current())return;
      setArchive(next);setFolder(target);
      setSelectors(previous=>({folders:[...new Set([...(offset?previous?.folders??[]:[]),...page.folders])],nextOffset:page.nextOffset}));
    }catch{
      if(alive.current)setStatus('Could not verify this archive folder. Choose another folder or go back.');
    }finally{working.current=false;if(alive.current)setBusy(false);}
  }
  async function save() {
    if(!archive||!path||phase!=='review'||working.current||tooLarge)return;
    working.current=true;setBusy(true);setStatus('');
    const op=new AbortController();operation.current=op;
    try {
      const result=await saveOwnedArchiveExport({token,archive,path,draft,isCurrent:current,supported:catalog?.supported===true,signal:op.signal});
      if(!await current())return;
      if(result==='verified'){setPhase('verified');setStatus('Saved and verified in the private archive.');emitCloudArchivesChanged();}
      else if(result==='unverified'){setPhase('unverified');setStatus('The save could not be verified. Check the file before trying again.');}
      else {
        setPhase('choose');
        setStatus(result==='conflict'?'The destination changed or that file already exists. Nothing was overwritten. Refresh the folder or choose another name.'
          : result==='cancelled'?'The source, account or screen changed. No save was started. Reopen this item to continue.'
          : result==='unsupported'?'This Gateway does not support saving here. No fallback write was attempted.'
          : 'The archive declined the save. Review your connection and permissions.');
      }
    } finally {working.current=false;if(alive.current)setBusy(false);}
  }
  async function check() {
    if(!archive||!path||working.current)return;
    working.current=true;setBusy(true);
    try {
      const found=await verifyOwnedArchiveExport(token,archive,path,draft.markdown,current);
      if(!await current())return;
      if(found){setPhase('verified');setStatus('The archive contains exactly the reviewed file.');emitCloudArchivesChanged();}
      else setStatus('Could not verify exact file contents. Check the Archive browser before retrying.');
    } finally {working.current=false;if(alive.current)setBusy(false);}
  }
  const text=(value:string,secondary=false)=><Text selectable style={{color:secondary?colors.textSecondary:colors.text}}>{value}</Text>;
  const button=(label:string,action:()=>void,disabled=busy)=><Pressable accessibilityRole="button" accessibilityState={{disabled}}
      disabled={disabled} onPress={action} style={styles.action}><Text style={{fontWeight:'600',color:disabled?colors.textSecondary:colors.tint}}>{label}</Text></Pressable>;
  return <View style={{gap:10}}>
    {button('Back',onBack)}
    <Text accessibilityRole="header" style={[styles.header,{color:colors.text}]}>Save to Archive</Text>
    {text(draft.title)}
    {tooLarge?text('This export exceeds 24,000 UTF-8 bytes. It will not be split or uploaded. Copy a smaller selection instead.',true)
      : phase==='verified'?null
      : phase==='unverified'?button('Check exact file in archive',()=>{void check();})
      : phase==='review'&&archive&&path?<>{text(archive.name+' / '+path)}
          {text('Expert AI Gateway saves one new Markdown file to this private GitHub-backed archive. This never overwrites a file or sends this content to an AI model.',true)}
          {text(draft.markdown)}
          {button('Create new file and verify',()=>{void save();})}
          {button('Change destination',()=>{setPhase('choose');setStatus('');})}
        </>
      : !catalog?button('Choose a private archive',()=>{void loadCatalog();})
      : !catalog.supported?text('Safe create-only export is not available on this Gateway. Nothing was uploaded.',true)
      : !archive?<>{text('Choose one Expert AI-managed private archive.',true)}
          {catalog.archives.length===0&&text('No supported private archives were found.',true)}
          {catalog.archives.map(option=><View key={option.id}>{button(option.name,()=>{void navigate(option,'');})}</View>)}
        </>
      : <>{text(archive.name+' / '+(folder||'Archive root'))}
          {button('Choose another archive',()=>{setArchive(null);setSelectors(null);setFolder('');setStatus('');})}
          {!selectors&&button('Refresh folders',()=>{void navigate(archive,folder);})}
          {!!folder&&button('Parent folder',()=>{void navigate(archive,folder.split('/').slice(0,-1).join('/'));})}
          {selectors?.folders.map(entry=><View key={entry}>{button('Open '+entry.split('/').at(-1),()=>{void navigate(archive,entry);})}</View>)}
          {selectors?.nextOffset!=null&&button('More folders',()=>{void navigate(archive,folder,selectors.nextOffset!);})}
          <TextInput value={filename} onChangeText={setFilename} maxLength={120} autoCapitalize="none" autoCorrect={false}
            editable={!busy} accessibilityLabel="New Markdown file name" style={[styles.input,{color:colors.text,borderColor:colors.textSecondary}]} />
          {button('Review exact file for this folder',()=>{setPhase('review');setStatus('');},busy||!selectors||!path||!draft.markdown.trim())}
        </>}
    {!!status&&<Text accessibilityLiveRegion="polite" style={{color:colors.textSecondary}}>{status}</Text>}
  </View>;
}
const styles=StyleSheet.create({
  header:{fontSize:18,fontWeight:'700'},
  action:{minHeight:44,justifyContent:'center',paddingHorizontal:4},
  input:{minHeight:44,borderWidth:StyleSheet.hairlineWidth,borderRadius:8,paddingHorizontal:8},
});
