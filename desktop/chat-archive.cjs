// CP3a: encrypted source-event journal, separate from the bounded model context.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {writeAtomicSync}=require('./ntfs-atomic.cjs');
const MAX_FILE=32*1024*1024,ID=/^[a-f0-9]{24}$/,maxMsgLen=r=>r==='assistant'?524288:16000;
function fail(code){return Object.assign(Error(code),{code});}
function digest(bytes){return crypto.createHash('sha256').update(bytes).digest('hex');}
class ChatArchive{
 constructor(root,safe){
  this.root=path.join(root,'history-archive-v1');this.safe=safe;this.cache=new Map();
  for(const name of ['head','commit','status','page','purge']){
   const method=this[name].bind(this);
   this[name]=(...args)=>{try{return method(...args);}catch(e){if(typeof e.code==='string'&&e.code.startsWith('ARCHIVE_'))throw e;throw fail('ARCHIVE_STORAGE_UNAVAILABLE_PRESERVED');}};
  }
 }

 directory(id){if(!ID.test(id))throw fail('ARCHIVE_INVALID_CHAT');return path.join(this.root,id);}
 checked(file){const s=fs.lstatSync(file);if(s.isSymbolicLink()||!s.isFile()||s.size>MAX_FILE)throw fail('ARCHIVE_INVALID_FILE');return fs.readFileSync(file);}
 ensure(id){for(const folder of [this.root,this.directory(id)]){if(!fs.existsSync(folder))fs.mkdirSync(folder,{recursive:true});if(fs.lstatSync(folder).isSymbolicLink()||!fs.statSync(folder).isDirectory())throw fail('ARCHIVE_INVALID_PATH');}}
 decode(file){try{if(!this.safe.isEncryptionAvailable())throw Error();return JSON.parse(this.safe.decryptString(this.checked(file)));}catch{throw fail('ARCHIVE_UNREADABLE_PRESERVED');}}
 encode(value){if(!this.safe.isEncryptionAvailable())throw fail('ARCHIVE_ENCRYPTION_UNAVAILABLE');const bytes=this.safe.encryptString(JSON.stringify(value));if(bytes.length>MAX_FILE)throw fail('ARCHIVE_RECORD_TOO_LARGE');return bytes;}
 atomic(file,bytes,immutable=false){
  try{
   writeAtomicSync(file,bytes,{immutable,mode:0o600});
  }catch{throw fail('ARCHIVE_STORAGE_WRITE_FAILED');}
 }
 signature(file){const s=fs.lstatSync(file);if(s.isSymbolicLink()||!s.isFile()||s.size>MAX_FILE)throw fail('ARCHIVE_INVALID_FILE');return [s.size,s.mtimeMs,s.ctimeMs,s.ino].join(':');}
 filename(id,seq){if(!Number.isSafeInteger(seq)||seq<1)throw fail('ARCHIVE_INVALID_CURSOR');return path.join(this.directory(id),String(seq).padStart(12,'0')+'.enc');}
 validateHead(h){if(h?.schema_version!==1||!Number.isSafeInteger(h.sequence)||h.sequence<0||!Number.isSafeInteger(h.total_messages)||!Number.isSafeInteger(h.total_events)||!Number.isSafeInteger(h.epoch)||!Array.isArray(h.rolling)||h.rolling.length>100||h.rolling.some(x=>!Number.isSafeInteger(x.id)||!['user','assistant'].includes(x.message?.role)||typeof x.message?.text!=='string'||x.message.text.length>maxMsgLen(x.message.role)))throw fail('ARCHIVE_INVALID_HEAD_PRESERVED');return h;}
 empty(){return {schema_version:1,sequence:0,hash:null,total_messages:0,total_events:0,epoch:0,rolling:[],coverage:'available_history_from_first_archived_write'};}
 readTransaction(id,seq){const file=this.filename(id,seq),bytes=this.checked(file),t=this.decode(file);if(t?.schema_version!==1||t.chat_id!==id||t.sequence!==seq||!Number.isSafeInteger(t.total_messages)||!Number.isSafeInteger(t.total_events)||!Number.isSafeInteger(t.epoch)||!Array.isArray(t.events)||t.events.length>200||!Array.isArray(t.after_ids)||t.after_ids.length>100||new Set(t.after_ids).size!==t.after_ids.length||t.after_ids.some(x=>!Number.isSafeInteger(x))||t.events.some(e=>!Number.isSafeInteger(e.id)||!['message_added','message_updated'].includes(e.kind)||!['user','assistant'].includes(e.message?.role)||typeof e.message.text!=='string'||e.message.text.length>maxMsgLen(e.message.role)))throw fail('ARCHIVE_INVALID_RECORD_PRESERVED');return {t,hash:digest(bytes)};}
 apply(head,t,hash){
  if(t.previous_hash!==head.hash||t.sequence!==head.sequence+1)throw fail('ARCHIVE_CHAIN_MISMATCH_PRESERVED');
  const rows=new Map(head.rolling.map(x=>[x.id,x]));
  for(const e of t.events){if(!Number.isSafeInteger(e.id)||!['message_added','message_updated'].includes(e.kind)||!['user','assistant'].includes(e.message?.role)||typeof e.message?.text!=='string'||e.message.text.length>maxMsgLen(e.message.role))throw fail('ARCHIVE_INVALID_RECORD_PRESERVED');rows.set(e.id,{id:e.id,message:e.message});}
  const rolling=t.after_ids.map(id=>{if(!rows.has(id))throw fail('ARCHIVE_MISSING_SOURCE_PRESERVED');return rows.get(id);});
  return this.validateHead({schema_version:1,sequence:t.sequence,hash,total_messages:t.total_messages,total_events:t.total_events,epoch:t.epoch,rolling,coverage:head.coverage});
 }
 head(id,{repair=true}={}){
  const dir=this.directory(id);if(fs.existsSync(this.root)&&fs.lstatSync(this.root).isSymbolicLink())throw fail('ARCHIVE_INVALID_PATH');if(!fs.existsSync(dir))return this.empty();if(fs.lstatSync(dir).isSymbolicLink())throw fail('ARCHIVE_INVALID_PATH');
  const file=path.join(dir,'head.enc'),cached=this.cache.get(id);if(cached&&fs.existsSync(file)&&this.signature(file)===cached.signature&&this.signature(this.filename(id,cached.head.sequence))===cached.transaction_signature&&!fs.existsSync(this.filename(id,cached.head.sequence+1)))return {...cached.head,recovered_transactions:0};let h=fs.existsSync(file)?this.validateHead(this.decode(file)):this.empty();
  if(h.sequence){const current=this.readTransaction(id,h.sequence);if(current.hash!==h.hash)throw fail('ARCHIVE_HEAD_MISMATCH_PRESERVED');}
  let recovered=0;
  while(fs.existsSync(this.filename(id,h.sequence+1))){if(recovered>=100)throw fail('ARCHIVE_RECOVERY_LIMIT_PRESERVED');const {t,hash}=this.readTransaction(id,h.sequence+1);h=this.apply(h,t,hash);recovered++;}
  if(recovered&&repair){try{this.atomic(file,this.encode(h));}catch{throw fail('ARCHIVE_COMMITTED_CACHE_PENDING');}}
  if(h.sequence&&fs.existsSync(file))this.cache.set(id,{head:h,signature:this.signature(file),transaction_signature:this.signature(this.filename(id,h.sequence))});
  return {...h,recovered_transactions:recovered};
 }
 commit(id,before,after,{kind='replace',message=null}={}){
  this.ensure(id);const h=this.head(id);let working=[...h.rolling],events=[],total=h.total_messages,epoch=h.epoch;
  const add=(m,source)=>{const e={id:++total,kind:'message_added',source,message:m};events.push(e);working.push({id:e.id,message:m});};
  if(!h.sequence){working=[];before.forEach(m=>add(m,'available_history_import'));}
  else if(JSON.stringify(h.rolling.map(x=>x.message))!==JSON.stringify(before)){
   if(h.rolling.length===before.length&&h.rolling.every((x,i)=>x.message?.role===before[i]?.role&&x.message?.text===before[i]?.text)){
    working=h.rolling.map((x,i)=>({id:x.id,message:before[i]}));
   }else throw fail('ARCHIVE_STALE_ROLLING_VIEW');
  }
  if(kind==='append')add(message,'new_message');
  else if(kind==='amend'){
   if(!working.length)throw fail('ARCHIVE_MISSING_SOURCE_PRESERVED');const prior=working.at(-1);working=working.slice(0,-1);working.push({id:prior.id,message});events.push({id:prior.id,kind:'message_updated',source:'metadata_or_explicit_update',message});
  }else{epoch++;working=[];after.forEach(m=>add(m,'explicit_window_replacement'));}
  working=working.slice(-100);if(JSON.stringify(working.map(x=>x.message))!==JSON.stringify(after))throw fail('ARCHIVE_INVALID_TRANSITION');
  const t={schema_version:1,chat_id:id,sequence:h.sequence+1,previous_hash:h.hash,recorded_at:new Date().toISOString(),occurred_at:null,epoch,total_messages:total,total_events:h.total_events+events.length,transition:kind,events,after_ids:working.map(x=>x.id)};
  this.cache.delete(id);const bytes=this.encode(t);this.atomic(this.filename(id,t.sequence),bytes,true);
  const next=this.apply(h,t,digest(bytes));
  try{this.atomic(path.join(this.directory(id),'head.enc'),this.encode(next));}catch{throw fail('ARCHIVE_COMMITTED_CACHE_PENDING');}
  this.cache.set(id,{head:next,signature:this.signature(path.join(this.directory(id),'head.enc')),transaction_signature:this.signature(this.filename(id,next.sequence))});return next;
 }
 status(id){const h=this.head(id);return {enabled:true,started:h.sequence>0,sequence:h.sequence,total_messages:h.total_messages,total_events:h.total_events,rolling_messages:h.rolling.length,coverage:h.coverage,recovered_transactions:h.recovered_transactions||0,model_retrieval:false};}
 page(id,{sequence=1,event=0}={}){
  const h=this.head(id);if(!Number.isSafeInteger(sequence)||sequence<1||!Number.isSafeInteger(event)||event<0||event>200||sequence>h.sequence+1)throw fail('ARCHIVE_INVALID_CURSOR');
  const entries=[];let chars=0,reads=0;
  while(sequence<=h.sequence&&entries.length<20&&reads<5){
   const {t}=this.readTransaction(id,sequence);reads++;if(event>t.events.length)throw fail('ARCHIVE_INVALID_CURSOR');
   while(event<t.events.length&&entries.length<20){const e=t.events[event];if(entries.length&&chars+e.message.text.length>64000)return {entries,next:{sequence,event},status:this.status(id)};entries.push({...e,sequence,epoch:t.epoch,recorded_at:t.recorded_at});chars+=e.message.text.length;event++;}
   if(event===t.events.length){sequence++;event=0;}
  }
  return {entries,next:sequence<=h.sequence?{sequence,event}:null,status:this.status(id)};
 }
 purge(id){if(fs.existsSync(this.root)&&fs.lstatSync(this.root).isSymbolicLink())throw fail('ARCHIVE_INVALID_PATH');this.cache.delete(id);const dir=this.directory(id);if(fs.existsSync(dir)){if(fs.lstatSync(dir).isSymbolicLink())throw fail('ARCHIVE_INVALID_PATH');try{fs.rmSync(dir,{recursive:true,force:false});}catch{throw fail('ARCHIVE_DELETE_INCOMPLETE');}}}
}
module.exports={ChatArchive};
