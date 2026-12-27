const crypto=require('node:crypto');
const digest=rows=>crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
// Read the authoritative source; never replace an unrelated active conversation.
async function createCallHandoff({textSession,chatStore,sourceChatId,request}){
 const source=textSession.state();if(source.busy||source.maintenance_busy)throw Error('Finish the text reply or history operation before opening voice calls.');
 if(!/^[a-f0-9]{24}$/.test(sourceChatId||'')||source.active!==sourceChatId)throw Error('TEXT_CHAT_CHANGED: Reopen voice calls from the current text conversation.');
 const rows=chatStore.validateMessages(source.messages||[]);
 const proof=digest(source.messages),previous=chatStore.load().active;let created;
 try{created=chatStore.create();chatStore.write(created.id,rows);await request('POST','/chat-scope',{chat_id:created.id});
  const current=textSession.state();if(current.active!==sourceChatId||current.busy||digest(current.messages)!==proof)throw Error('TEXT_CHAT_CHANGED: The conversation changed during transfer. Try again.');
  if(chatStore.load().active!==previous)throw Error('ASSISTANT_CHAT_CHANGED: The selected Assistant conversation changed during transfer.');
  chatStore.activate(created.id);return{synced:true,chat_id:created.id,source_chat_id:sourceChatId,message_count:rows.length,mode:'new_assistant_copy',archive_shared:false};
 }catch(error){if(created){if(chatStore.load().active===created.id)chatStore.activate(previous);await request('POST','/chat-scope',{chat_id:chatStore.load().active}).catch(()=>{});try{chatStore.remove(created.id);}catch{}}throw error;}
}
module.exports={createCallHandoff};
