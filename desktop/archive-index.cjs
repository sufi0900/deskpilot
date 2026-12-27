// Rebuildable encrypted lexical checkpoint; journal sources remain authoritative.
const fs=require('node:fs'),path=require('node:path');
const INDEX_BYTES=16*1024*1024;
const LIMITS=Object.freeze({transactions:256,bytes:4*1024*1024,user_characters:2000000,records:10000,milliseconds:2000});
const active=new WeakSet();
const error=message=>{throw Error(message);};
function validate(snapshot,arc,id,limits){
 if(snapshot?.version!==1||snapshot.chat_id!==id||!Array.isArray(snapshot.records)||snapshot.records.length>limits.records||!Number.isSafeInteger(snapshot.characters)||snapshot.characters<0||snapshot.characters>limits.user_characters)error('invalid');
 arc.validateHead(snapshot.head);if(snapshot.head.sequence<1||typeof snapshot.genesis!=='string')error('invalid');
 let total=0;const ids=new Set();
 for(const r of snapshot.records){if(!Number.isSafeInteger(r.id)||r.id<1||r.id>snapshot.head.total_messages||ids.has(r.id)||r.epoch!==snapshot.head.epoch||!Number.isSafeInteger(r.sequence)||r.sequence<1||r.sequence>snapshot.head.sequence||!/^[a-f0-9]{64}$/.test(r.hash)||typeof r.text!=='string'||r.text.length>16000||!Array.isArray(r.tokens)||r.tokens.some(t=>typeof t!=='string'||t.length>16000))error('invalid');ids.add(r.id);total+=r.text.length;}
 if(total!==snapshot.characters)error('invalid');return snapshot;
}
async function loadIndex({archive:arc,chatId:id,signal,terms,limits=LIMITS}){
 if(active.has(arc))return {status:'limited',records:[],reason:'busy'};active.add(arc);
 const started=Date.now(),file=path.join(arc.directory(id),'lookup-index.enc');let reads=0,bytes=0,snapshot;
 const check=()=>{if(signal?.aborted)error('cancelled');if(Date.now()-started>=limits.milliseconds)error('limited');};
 const stats=()=>({transactions_processed:reads,processed_sequence:snapshot?.head.sequence||0});
 try{
  check();const target=arc.head(id);if(!target.sequence)return {status:'ready',records:[],head:target,...stats()};
  if(fs.existsSync(file)){
   try{const size=fs.lstatSync(file).size;if(size>INDEX_BYTES)error('invalid');snapshot=validate(arc.decode(file),arc,id,limits);
    if(snapshot.head.sequence>target.sequence||arc.readTransaction(id,1).hash!==snapshot.genesis||arc.readTransaction(id,snapshot.head.sequence).hash!==snapshot.head.hash)error('invalid');
   }catch{snapshot=null;} // Invalid derived state is rebuilt; canonical sources are never replaced.
  }
  if(!snapshot)snapshot={version:1,chat_id:id,genesis:null,head:arc.empty(),characters:0,records:[]};
  const records=new Map(snapshot.records.map(r=>[r.id,r]));let dirty=false,stopped=false;
  while(snapshot.head.sequence<target.sequence){
   check();const n=snapshot.head.sequence+1,size=fs.lstatSync(arc.filename(id,n)).size;
   if(reads>=limits.transactions||bytes+size>limits.bytes){stopped=true;break;}
   const {t,hash}=arc.readTransaction(id,n);reads++;bytes+=size;const next=arc.apply(snapshot.head,t,hash);
   if(t.transition==='replace'){records.clear();snapshot.characters=0;}
   for(const e of t.events){
    if(t.transition==='replace'&&!t.after_ids.includes(e.id))continue;
    const old=records.get(e.id);if(old)snapshot.characters-=old.text.length;
    if(e.message.role==='user'){records.set(e.id,{id:e.id,sequence:n,epoch:t.epoch,hash,text:e.message.text,tokens:terms(e.message.text)});snapshot.characters+=e.message.text.length;}else records.delete(e.id);
   }
   if(snapshot.characters>limits.user_characters||records.size>limits.records)error('limited');
   snapshot.head=next;if(n===1)snapshot.genesis=hash;dirty=true;
   await new Promise(resolve=>setImmediate(resolve));
   if(Date.now()-started>=limits.milliseconds){stopped=true;break;}
  }
  if(signal?.aborted)error('cancelled');snapshot.records=[...records.values()];
  // Publish only a complete verified prefix. A later request resumes its tail.
  if(dirty){const encoded=arc.encode(snapshot);if(encoded.length>INDEX_BYTES)error('limited');arc.atomic(file,encoded);}
  if(stopped)return {status:dirty?'indexing':'limited',records:[],target_sequence:target.sequence,...stats()};
  check();const latest=arc.head(id);if(snapshot.head.hash!==target.hash||latest.hash!==target.hash)error('changed');
  return {status:'ready',records:snapshot.records,head:target,...stats()};
 }catch(e){return {status:signal?.aborted?'cancelled':e.message==='limited'?'limited':'unavailable',records:[],...stats()};}
 finally{active.delete(arc);}
}
function verifySources(archive,id,rows){
 const seen=new Map();for(const r of rows){let transaction=seen.get(r.sequence);if(!transaction){transaction=archive.readTransaction(id,r.sequence);seen.set(r.sequence,transaction);}if(transaction.hash!==r.hash)error('changed');const source=transaction.t.events.find(e=>e.id===r.id&&e.message.role==='user');if(!source||source.message.text!==r.text)error('changed');}
}
module.exports={loadIndex,verifySources,LIMITS,INDEX_BYTES};
