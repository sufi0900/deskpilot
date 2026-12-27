// U6.4 Cross-chat and cross-project contamination prevention gates
// Ensures deleted memories, task context, and project-specific knowledge
// never leak across chat or project boundaries.

function validateContaminationGate({
 sourceChatId=null,
 targetChatId=null,
 memoryScope='general',
 activeProject='General',
 memoryProject='General',
 deletedIds=new Set()
}={}){
 if(sourceChatId&&targetChatId&&sourceChatId!==targetChatId){
  return {
   permitted:false,
   reason:'cross_chat_isolation_violation',
   message:'Context, approvals, and task state from a different chat cannot be injected into the active chat.'
  };
 }
 const cleanActiveProj=String(activeProject||'General').trim().toLowerCase();
 const cleanMemProj=String(memoryProject||'General').trim().toLowerCase();
 if(cleanMemProj!=='general'&&cleanMemProj!==cleanActiveProj){
  return {
   permitted:false,
   reason:'cross_project_isolation_violation',
   message:`Knowledge pack belongs to project "${memoryProject}" and cannot leak into project "${activeProject}".`
  };
 }
 return {permitted:true,reason:'scoped_access_permitted'};
}

function sanitizeMemoryContext(items=[],activeChatId=null,activeProject='General',deletedIds=new Set()){
 if(!Array.isArray(items))return [];
 const removed=deletedIds instanceof Set?deletedIds:new Set(Array.isArray(deletedIds)?deletedIds:[]);
 return items.filter(item=>{
  if(!item||typeof item!=='object')return false;
  if(item.id&&removed.has(item.id))return false;
  if(item.execution_authorized===true)return false;
  const gate=validateContaminationGate({
   sourceChatId:item.chat_id||activeChatId,
   targetChatId:activeChatId,
   memoryScope:item.scope||'general',
   activeProject,
   memoryProject:item.project||'General'
  });
  return gate.permitted;
 });
}

module.exports={
 validateContaminationGate,
 sanitizeMemoryContext
};
