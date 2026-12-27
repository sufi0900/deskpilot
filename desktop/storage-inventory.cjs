// Local metadata only. No file reads, migration, deletion or outbound requests.
const fs=require('node:fs/promises'),path=require('node:path');
function locations({appRoot,dataRoot,desktopProfile}){
 const root=path.resolve(dataRoot);
 return {data_root:root,desktop_profile:path.resolve(desktopProfile),profile_outside_data:path.relative(root,path.resolve(desktopProfile)).split(path.sep).includes('..')||path.isAbsolute(path.relative(root,path.resolve(desktopProfile))),items:[
  ['assistant_history','conversations.enc','Encrypted rolling Assistant chats'],
  ['text_history','text-chat/conversations.enc','Encrypted rolling Text Chat chats'],
  ['text_archive','text-chat/history-archive-v1','Encrypted Text Chat source archive (starts lazily on a saved turn)'],
  ['text_safety_copies','text-chat/archive-safety-copies-v1','Owner-created local encrypted source safety copies'],
  ['preserved_catalogs','text-chat/recovery-preserved','Catalog bytes preserved before a restore'],
  ['tasks','tasks.sqlite3','Task records; database is not wholly encrypted'],
  ['work_memory','work-memory.sqlite3','Work memory; payload protection differs from metadata'],
  ['workspace','Workspace','Authorized workspace files'],['artifacts','Artifacts','Saved artifacts'],
  ['browser_profile','AgentControlProfile','Controlled browser profile'],['speech_model','SpeechModel','Recognition model']
 ].map(([id,relative,description])=>({id,path:path.join(root,relative),description})),piper_default:path.join(path.resolve(appRoot),'models','piper'),piper_note:'Default only; configured Piper model paths may be elsewhere.'};
}
async function scan(directory,{maxEntries=10000,maxMs=1500}={}){
 const start=Date.now(),queue=[directory];let bytes=0,entries=0,links=0,errors=0,limited=false;
 try{const s=await fs.lstat(directory);if(s.isSymbolicLink())return {status:'skipped_link',bytes:0,entries:0,links:1,errors:0};if(!s.isDirectory())return {status:'not_directory',bytes:0,entries:0,links:0,errors:0};}
 catch(e){return {status:e.code==='ENOENT'?'missing':'unavailable',bytes:null,entries:0,links:0,errors:1};}
 while(queue.length&&!limited){
  const dir=queue.pop();let handle;
  try{
   // Check again before opening; never intentionally traverse directory links.
   if((await fs.lstat(dir)).isSymbolicLink()){links++;continue;}
   handle=await fs.opendir(dir);
   for await(const entry of handle){
    if(entries>=maxEntries||Date.now()-start>=maxMs){limited=true;break;}
    entries++;const name=path.join(dir,entry.name);
    try{const s=await fs.lstat(name);if(s.isSymbolicLink()){links++;continue;}if(s.isDirectory())queue.push(name);else if(s.isFile())bytes+=s.size;}catch{errors++;}
   }
  }catch{errors++;}
 }
 return {status:limited||errors||links?'partial':'complete',bytes,entries,links,errors,limited,elapsed_ms:Date.now()-start,measurement:'logical file bytes; partial values are lower bounds, not allocated disk space'};
}
function createInventory(options){
 const manifest=locations(options);let pending=null;
 async function inspect(){
  const usage=await scan(manifest.data_root);
  let volume=null;try{const s=await fs.statfs(manifest.data_root);volume={available_bytes:Number(s.bavail)*Number(s.bsize),total_bytes:Number(s.blocks)*Number(s.bsize)};}catch{}
  return {schema_version:1,measured_at:new Date().toISOString(),...manifest,usage,volume,scope:'Data-root usage only. External DesktopProfile, external models, backups and user source files are excluded. SQLite sidecars inside this root are included.',budget:{status:'proposal_only',bytes:5_000_000_000,enforced:false,preallocated:false},history:{max_chats:50,max_messages_per_chat:100,max_message_characters:16000,durable_archive:false},migration_performed:false};
 }
 return {inspect(){if(!pending)pending=inspect().finally(()=>{pending=null;});return pending;}};
}
module.exports={locations,scan,createInventory};
