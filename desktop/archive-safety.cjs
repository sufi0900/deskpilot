// Local encrypted per-chat safety copies. No provider calls, arbitrary paths or live-file overwrite restore.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {ChatArchive}=require('./chat-archive.cjs');
const ID=/^[a-f0-9]{24}$/,MAX_BYTES=64*1024*1024,MAX_RECORDS=1000,MAX_CATALOG=32*1024*1024;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex'),fresh=()=>crypto.randomBytes(12).toString('hex');
const fail=code=>Object.assign(Error(code),{code});
const yieldIO=()=>new Promise(resolve=>setImmediate(resolve));
class ArchiveSafety{
 constructor(store){if(!store.archive)throw fail('ARCHIVE_DISABLED');this.store=store;this.arc=store.archive;this.root=path.join(store.root,'archive-safety-copies-v1');this.previews=new Map();}
 folder(id){if(!ID.test(id))throw fail('ARCHIVE_INVALID_COPY_ID');return path.join(this.root,id);}
 guard(folder,create=false){if(create&&!fs.existsSync(folder))fs.mkdirSync(folder,{recursive:true});if(fs.existsSync(folder)&&(!fs.lstatSync(folder).isDirectory()||fs.lstatSync(folder).isSymbolicLink()))throw fail('ARCHIVE_INVALID_PATH');}
 boundary(){this.guard(this.root);this.guard(this.arc.root);}
 checkTime(start){if(Date.now()-start>60000)throw fail('ARCHIVE_SAFETY_TIME_LIMIT');}
 catalog(){
  const file=this.store.file;if(!fs.existsSync(file))return {mode:'missing',digest:null,state:null};
  const s=fs.lstatSync(file);if(s.isSymbolicLink()||!s.isFile()||s.size>MAX_CATALOG)throw fail('ARCHIVE_CATALOG_LIMIT_PRESERVED');
  const bytes=fs.readFileSync(file),fingerprint=hash(bytes);let state;
  try{state=JSON.parse(this.store.safe.decryptString(bytes));if(!Array.isArray(state.chats)||!state.chats.length||state.chats.length>50||new Set(state.chats.map(c=>c.id)).size!==state.chats.length||!state.chats.some(c=>c.id===state.active)||!Array.isArray(state.notes))throw Error();for(const c of state.chats){if(!ID.test(c.id)||typeof c.title!=='string')throw Error();this.store.validateMessages(c.messages);}}
  catch{return {mode:'unreadable',digest:fingerprint,state:null};}
  return {mode:'readable',digest:fingerprint,state};
 }
 manifest(id){this.boundary();const dir=this.folder(id);this.guard(dir);const m=this.arc.decode(path.join(dir,'manifest.enc'));if(m?.schema_version!==1||m.backup_id!==id||!ID.test(m.source_chat_id)||!Number.isInteger(m.sequence)||m.sequence<1||m.sequence>MAX_RECORDS||!Array.isArray(m.files)||m.files.length!==m.sequence||m.files.some((x,i)=>x.sequence!==i+1||!Number.isSafeInteger(x.bytes)||x.bytes<1||!/^[a-f0-9]{64}$/.test(x.sha256)))throw fail('ARCHIVE_INVALID_SAFETY_COPY');return m;}
 list(){this.boundary();const items=[];if(fs.existsSync(this.root)){const names=fs.readdirSync(this.root);if(names.length>100)throw fail('ARCHIVE_SAFETY_DIRECTORY_LIMIT');for(const id of names.filter(n=>ID.test(n))){try{const m=this.manifest(id);items.push({id,title:String(m.title||'Saved conversation').slice(0,80),created_at:m.created_at,sequence:m.sequence,total_messages:m.total_messages,bytes:m.bytes,integrity:'not_checked'});}catch{items.push({id,title:'Unreadable safety copy',integrity:'unreadable'});}}}
  return {enabled:true,items:items.sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))),location:this.root,scope:'Text Chat sources only; same local disk and operating-system encryption identity. Independent backup/key recovery is not provided.',limits:{bytes_per_copy:MAX_BYTES,transactions_per_copy:MAX_RECORDS,copies:20}};
 }
 async verify(id){
  const start=Date.now(),m=this.manifest(id),reader=new ChatArchive(this.store.root,this.store.safe);reader.root=this.folder(id);let h=reader.empty(),bytes=0;
  this.guard(path.join(reader.root,m.source_chat_id));
  for(const entry of m.files){this.checkTime(start);const raw=reader.checked(reader.filename(m.source_chat_id,entry.sequence));bytes+=raw.length;if(bytes>MAX_BYTES||raw.length!==entry.bytes||hash(raw)!==entry.sha256)throw fail('ARCHIVE_SAFETY_INTEGRITY_FAILED');const {t,hash:digest}=reader.readTransaction(m.source_chat_id,entry.sequence);h=reader.apply(h,t,digest);await yieldIO();}
  if(h.hash!==m.last_hash||h.total_messages!==m.total_messages||h.sequence!==m.sequence||bytes!==m.bytes)throw fail('ARCHIVE_SAFETY_INTEGRITY_FAILED');
  return {manifest:m,head:h,reader,manifest_digest:hash(this.arc.checked(path.join(this.folder(id),'manifest.enc')))};
 }
 async create(chatId){
  this.boundary();const chat=this.store.chat(chatId),h=this.arc.head(chatId);if(!h.sequence)throw fail('ARCHIVE_NOT_STARTED');if(h.sequence>MAX_RECORDS)throw fail('ARCHIVE_SAFETY_RECORD_LIMIT');if(this.list().items.length>=20)throw fail('ARCHIVE_SAFETY_COPY_LIMIT');
  this.guard(this.root,true);const id=fresh(),stage=path.join(this.root,'.pending-'+id),start=Date.now();fs.mkdirSync(stage,{mode:0o700});this.guard(stage);const target=path.join(stage,chatId);this.guard(target,true);
  try{let bytes=0;const files=[];let check=this.arc.empty();
   for(let sequence=1;sequence<=h.sequence;sequence++){this.checkTime(start);const source=this.arc.filename(chatId,sequence),raw=this.arc.checked(source);bytes+=raw.length;if(bytes>MAX_BYTES)throw fail('ARCHIVE_SAFETY_BYTE_LIMIT');const {t,hash:digest}=this.arc.readTransaction(chatId,sequence);if(hash(raw)!==digest)throw fail('ARCHIVE_SAFETY_SOURCE_CHANGED');check=this.arc.apply(check,t,digest);this.arc.atomic(path.join(target,path.basename(source)),raw,true);files.push({sequence,bytes:raw.length,sha256:digest});await yieldIO();}
   if(check.hash!==h.hash||check.total_messages!==h.total_messages)throw fail('ARCHIVE_SAFETY_SOURCE_CHANGED');
   const m={schema_version:1,backup_id:id,source_chat_id:chatId,title:chat.title,preferences:this.store.preferences(chatId),created_at:new Date().toISOString(),sequence:h.sequence,last_hash:h.hash,total_messages:h.total_messages,bytes,files};
   this.arc.atomic(path.join(stage,'manifest.enc'),this.arc.encode(m),true);if(fs.existsSync(this.folder(id)))throw fail('ARCHIVE_SAFETY_ID_COLLISION');fs.renameSync(stage,this.folder(id));return {saved:true,id,sequence:h.sequence,total_messages:h.total_messages,bytes};
  }finally{if(fs.existsSync(stage))try{fs.rmSync(stage,{recursive:true});}catch{}}
 }
 async preview(id){const v=await this.verify(id),c=this.catalog();if(c.state?.chats.length>=50)throw fail('ARCHIVE_CHAT_LIMIT');const token=fresh(),expires=Date.now()+10*60*1000;
  // Keep only a few short-lived review records, never source contents.
  for(const [k,p] of this.previews)if(p.expires<Date.now())this.previews.delete(k);if(this.previews.size>=5)this.previews.delete(this.previews.keys().next().value);
  this.previews.set(token,{id,manifest_digest:v.manifest_digest,catalog_digest:c.digest,catalog_mode:c.mode,expires});
  return {token,backup_id:id,title:v.manifest.title,total_messages:v.head.total_messages,rolling_messages:v.head.rolling.length,sequence:v.head.sequence,catalog_mode:c.mode,expires_at:new Date(expires).toISOString(),restores_as:'new_conversation',existing_sources:'preserved',catalog_action:c.mode==='readable'?'add_recovered_copy':'preserve_existing_catalog_if_present_and_create_recovered_catalog',warning:'This restores one conversation as a new copy. It does not restore shared notes, provider credentials, PC files or tasks. Original sources and any existing catalog bytes are preserved.'};
 }
 async restore(token){
  const p=this.previews.get(token);if(!p||p.expires<Date.now())throw fail('ARCHIVE_REVIEW_EXPIRED');const v=await this.verify(p.id),c=this.catalog();if(v.manifest_digest!==p.manifest_digest||c.digest!==p.catalog_digest||c.mode!==p.catalog_mode)throw fail('ARCHIVE_REVIEW_STALE');if(c.state?.chats.length>=50)throw fail('ARCHIVE_CHAT_LIMIT');
  this.previews.delete(token);this.guard(this.arc.root,true);const id=fresh(),stage=path.join(this.arc.root,'.restore-'+id),start=Date.now();fs.mkdirSync(stage,{mode:0o700});this.guard(stage);let published=false,preserved=null;
  try{let head=this.arc.empty();
   for(let sequence=1;sequence<=v.head.sequence;sequence++){this.checkTime(start);const {t,hash:sourceHash}=v.reader.readTransaction(v.manifest.source_chat_id,sequence);if(sourceHash!==v.manifest.files[sequence-1].sha256)throw fail('ARCHIVE_SAFETY_INTEGRITY_FAILED');const translated={...t,chat_id:id,previous_hash:head.hash,recovered_from_chat:v.manifest.source_chat_id};const bytes=this.arc.encode(translated);this.arc.atomic(path.join(stage,String(sequence).padStart(12,'0')+'.enc'),bytes,true);head=this.arc.apply(head,translated,hash(bytes));await yieldIO();}
   this.arc.atomic(path.join(stage,'head.enc'),this.arc.encode(head));
   // Recheck immediately before publication; a stale preview never replaces a newer catalog.
   const current=this.catalog();if(current.digest!==p.catalog_digest||current.mode!==p.catalog_mode)throw fail('ARCHIVE_REVIEW_STALE');
   if(current.digest){const parent=path.join(this.store.root,'recovery-preserved');this.guard(parent,true);preserved=path.join(parent,fresh()+'.enc');const originalBytes=fs.readFileSync(this.store.file);if(hash(originalBytes)!==current.digest)throw fail('ARCHIVE_REVIEW_STALE');this.arc.atomic(preserved,originalBytes,true);}
   if(fs.existsSync(this.arc.directory(id)))throw fail('ARCHIVE_SAFETY_ID_COLLISION');fs.renameSync(stage,this.arc.directory(id));published=true;
   const chat={id,title:('Recovered: '+String(v.manifest.title||'Conversation')).slice(0,80),renamed:true,messages:head.rolling.map(x=>x.message),updated:new Date().toISOString(),preferences:v.manifest.preferences,evidence_ledger:[]};
   this.store.state=current.state?{...current.state,active:id,chats:[chat,...current.state.chats]}:{active:id,chats:[chat],notes:[]};
   try{this.store.save();}catch{this.store.state=null;throw fail('ARCHIVE_RESTORE_CATALOG_PENDING');}
   return {restored:true,chat_id:id,originals_preserved:true,preserved_catalog:preserved?path.basename(preserved):null,catalog_mode:p.catalog_mode,model_replayed:false};
  }finally{if(!published&&fs.existsSync(stage))try{fs.rmSync(stage,{recursive:true});}catch{}}
 }
 remove(id){this.boundary();const dir=this.folder(id);this.guard(dir);if(!fs.existsSync(dir))throw fail('ARCHIVE_SAFETY_COPY_NOT_FOUND');fs.rmSync(dir,{recursive:true});for(const [token,p] of this.previews)if(p.id===id)this.previews.delete(token);return {deleted:true,id};}
}
module.exports={ArchiveSafety};
