const crypto=require('node:crypto');
// One atomic encrypted catalog publication. Original Assistant files stay untouched.
function migrateAssistantHistory({legacy,target}){
 const current=target.load();
 if(current.unified_migration?.version===1)return current.unified_migration;
 const source=legacy.load(),next=structuredClone(current),mapping={};
 for(const chat of source.chats){
  const messages=target.validateMessages(chat.messages);
  // Empty legacy placeholders carry no conversation to migrate.
  if(!messages.length)continue;
  const id=crypto.createHash('sha256').update('legacy-assistant:'+chat.id).digest('hex').slice(0,24);
  if(next.chats.some(c=>c.id===id))throw Error('Legacy conversation ID conflict. Existing histories were preserved.');
  mapping[chat.id]=id;
  next.chats.push({...structuredClone(chat),id,messages,legacy_assistant_id:chat.id,title:chat.title||'Previous Assistant conversation',renamed:true});
 }
 const existing=new Set(next.notes.map(n=>n.id));
 for(const note of source.notes||[]){
  const id=crypto.createHash('sha256').update('legacy-assistant-note:'+note.id).digest('hex').slice(0,24);
  if(existing.has(id))throw Error('Legacy note ID conflict. Existing histories were preserved.');
  next.notes.push({...structuredClone(note),id,source_chat:mapping[note.source_chat]||null});existing.add(id);
 }
 next.unified_migration={version:1,imported_chats:Object.keys(mapping).length,imported_notes:(source.notes||[]).length,mapping,originals_preserved:true};
 target.state=next;
 try{target.save();}catch(e){target.state=current;throw e;}
 return next.unified_migration;
}
module.exports={migrateAssistantHistory};
