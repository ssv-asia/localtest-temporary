import { listManagedArchiveFiles, readManagedArchiveFile } from '@/lib/cloud-agent';
import { resilientFetch } from '@/lib/gateway-client';

export const ARCHIVE_EXPORT_MAX_BYTES = 24_000;
export type ArchiveExportDraft = { title: string; filename: string; markdown: string; verifySource: () => Promise<boolean> };
export type ArchiveExportDestination = { id: string; name: string };
export type ArchiveExportOutcome = 'verified' | 'conflict' | 'unsupported' | 'denied' | 'unverified' | 'cancelled';
const cleanPart = (part: string) => !!part && part === part.trim() && !part.startsWith('.') &&
  !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\\<>:`%]/.test(part);
const validId = (id: string) => /^[a-f0-9]{20}$/.test(id);

export function archiveExportSize(markdown: string): number {
  let bytes = 0;
  for (const char of markdown) {
    const cp=char.codePointAt(0)!;
    if (cp >= 0xd800 && cp <= 0xdfff) return Infinity;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (bytes > ARCHIVE_EXPORT_MAX_BYTES) return Infinity;
  }
  return bytes;
}
export function suggestedArchiveFilename(title: string, fallback = 'expert-ai-export'): string {
  const safe = title.normalize('NFKC').toLowerCase().replace(/\.(?:md|markdown|txt)$/i,'')
    .replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-+|-+$/g,'').slice(0,64).replace(/-+$/,'');
  return (safe || fallback) + '.md';
}
export function archiveExportPath(folder: string, filename: string): string | null {
  if (!filename.toLowerCase().endsWith('.md') || filename.includes('/') || !cleanPart(filename) ||
      (folder && !folder.split('/').every(cleanPart))) return null;
  const path = folder ? folder + '/' + filename : filename;
  return path.length <= 240 ? path : null;
}

export async function listOwnedArchiveExportDestinations(token: string, signal?: AbortSignal) {
  const response=await resilientFetch('/v1/archives',{headers:{Authorization:'Bearer '+token}},
    {singleAttempt:true,retries:0,attemptTimeoutMs:9000,signal});
  if(!response.ok)throw Error('Could not verify your private archives.');
  const body=await response.json();
  const supported=body?.capabilities?.ownedArchiveExport===true;
  const rows: unknown[] = Array.isArray(body?.archives)?body.archives:[];
  const archives=rows.filter((row): row is ArchiveExportDestination => {
    const r = row as { id?: string; name?: string; visibility?: string; source?: string } | null;
    return !!r && typeof r.id==='string' && validId(r.id) && typeof r.name==='string' &&
      r.name.trim().length>0 && r.visibility==='private' && r.source==='managed';
  }).slice(0,100).map(({id,name})=>({id,name}));
  return {supported,archives};
}

export async function listArchiveExportFolders(token: string, archive: ArchiveExportDestination, folder: string, offset=0) {
  if(!validId(archive.id)|| (folder&&!folder.split('/').every(cleanPart)))throw Error('Choose a valid private archive folder.');
  const result=await listManagedArchiveFiles(token,archive.id,offset,50,folder);
  const prefix=folder?folder+'/':'';
  const folders=result.files.filter(x=>x.entryType==='directory' && typeof x.path==='string' && x.path.startsWith(prefix))
    .map(x=>x.path).filter(path=>cleanPart(path.slice(prefix.length)) && !path.slice(prefix.length).includes('/'));
  const nextOffset=result.nextOffset;
  return {folders:[...new Set(folders)],nextOffset:typeof nextOffset==='number'&&Number.isInteger(nextOffset)&&nextOffset>offset?nextOffset:null};
}

export async function verifyOwnedArchiveExport(token: string, archive: ArchiveExportDestination, path: string, markdown: string,
  isCurrent: () => Promise<boolean>): Promise<boolean> {
  if(!validId(archive.id)||!path.toLowerCase().endsWith('.md')||!path.split('/').every(cleanPart)||!await isCurrent())return false;
  try {
    const read=await readManagedArchiveFile(token,archive.id,path);
    return !!await isCurrent() && read.truncated===false && read.content===markdown;
  } catch { return false; }
}

export async function saveOwnedArchiveExport(input: {token: string; archive: ArchiveExportDestination; path: string; draft: ArchiveExportDraft;
  supported: boolean; isCurrent: () => Promise<boolean>; signal?: AbortSignal}): Promise<ArchiveExportOutcome> {
  const {token,archive,path,draft,isCurrent,signal}=input;
  if(!input.supported)return 'unsupported';
  const parts=path.split('/');
  if(!validId(archive.id)||archiveExportPath(parts.slice(0,-1).join('/'),parts.at(-1)??'')!==path
      ||!draft.markdown.trim()||archiveExportSize(draft.markdown)>ARCHIVE_EXPORT_MAX_BYTES)return 'denied';
  if(signal?.aborted||!await isCurrent().catch(()=>false)||
      !await draft.verifySource().catch(()=>false)||!await isCurrent().catch(()=>false)||signal?.aborted)return 'cancelled';
  try {
    const response=await resilientFetch('/v1/archives/'+archive.id+'/file?'+new URLSearchParams({path}), {
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({content:draft.markdown,createOnly:true}),
    },{singleAttempt:true,retries:0,attemptTimeoutMs:24000,signal});
    if(response.status===409)return 'conflict';
    if([404,405,501].includes(response.status))return 'unsupported';
    if(response.status>=400&&response.status<500)return 'denied';
    if(response.status!==201)return 'unverified';
    const receipt=await response.json();
    if(receipt?.ok!==true||receipt.verified!==true||receipt.createOnly!==true||receipt.path!==path)return 'unverified';
    return await verifyOwnedArchiveExport(token,archive,path,draft.markdown,isCurrent)?'verified':'unverified';
  } catch { return 'unverified'; } // A remote write may have completed; never replay it.
}
