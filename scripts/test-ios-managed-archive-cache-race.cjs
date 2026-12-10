const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const ts=require('typescript');
const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'..','lib','managed-archive-offline-store.ts'),'utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const files=new Map();
const delay=()=>new Promise(resolve=>setImmediate(resolve));
const mock={
 documentDirectory:'private/',
 getInfoAsync:async p=>{await delay();return {exists:files.has(p)};},
 readAsStringAsync:async p=>{await delay();if(!files.has(p))throw Error('not found');return files.get(p);},
 makeDirectoryAsync:delay,
 writeAsStringAsync:async(p,data)=>{await delay();files.set(p,data);},
};
function instance(){
 const mod={exports:{}};
 new Function('exports','require',code)(mod.exports,name=>{
   assert.equal(name,'expo-file-system/legacy');
   return mock;
 });
 return mod.exports;
}
(async()=>{
 const store=instance(), account='Owner@example.test', other='Different@example.test', id='example1', note='notes/test.md';
 const stale={path:note,content:'first offline draft',updatedAt:'v1',pendingSync:true};
 const fresh={...stale,content:'newer offline draft'};
 const sameArchive={id,name:'Archive'};
 await Promise.all([
  store.writeManagedArchiveMetadataCache(account,sameArchive),
  store.writeManagedArchiveFolderCache(account,id,'notes',[{path:note,size:1}]),
  store.writeManagedArchiveFileCache(account,id,stale),
  store.writeManagedArchiveFolderCache(account,id,'other',[{path:'other/example.md',size:2}]),
  store.writeManagedArchiveFileCache(other,id,{path:note,content:'other account',updatedAt:'v5'}),
 ]);
 let disk=instance();
 assert.deepEqual(await disk.readManagedArchiveMetadataCache(account,id),sameArchive);
 assert.deepEqual(await disk.readManagedArchiveFileCache(account,id,note),stale);
 assert.deepEqual(await disk.readManagedArchiveFolderCache(account,id,'notes'),[{path:note,size:1}]);
 assert.deepEqual(await disk.readManagedArchiveFolderCache(account,id,'other'),[{path:'other/example.md',size:2}]);
 assert.equal((await disk.readManagedArchiveFileCache(other,id,note)).content,'other account');
 assert.equal(await store.writeManagedArchiveFileCache(account,id,{path:note,content:'stale remote',updatedAt:'v0'}),false);
 const [,ack]=await Promise.all([
   store.writeManagedArchiveFileCache(account,id,fresh),
   store.removePendingManagedArchiveFile(account,id,note,'v2',stale),
 ]);
 assert.equal(ack,false);
 assert.deepEqual(await instance().readManagedArchiveFileCache(account,id,note),fresh);
 assert.equal(await store.removePendingManagedArchiveFile(account,id,note,'v3',fresh),true);
 assert.deepEqual(await instance().readManagedArchiveFileCache(account,id,note),{path:note,content:fresh.content,updatedAt:'v3'});
 console.log('PASS concurrent managed archive index writes preserve folders, metadata and exact pending drafts across restarts and accounts');
})().catch(e=>{console.error(e);process.exitCode=1;});
