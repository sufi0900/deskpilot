const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {TextSession,TEXT_POLICY}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');
const {detectTaskProposalIntent,isLegacyRefusalReply,stripLegacyRefusalSentences}=require('../desktop/conversation-core/durable-work.cjs');

(async()=>{
 const screenshotPrompt='open the browser tab chatgpt and ask him to create one visual and then download it to my drive d';

 // 1. Verify detectTaskProposalIntent recognizes the exact screenshot prompt and other natural browser/PC workflows
 const intent=detectTaskProposalIntent(screenshotPrompt);
 assert.equal(intent.isTaskProposal,true,'Screenshot prompt must be detected as an inline executable task');
 assert.equal(detectTaskProposalIntent('Can you open browsers?').isTaskProposal,false,'Pure capability question must remain non-task');

 // 2. Verify TEXT_POLICY no longer instructs the LLM to refuse or switch to Tasks workspace
 assert(!/switch over to the Tasks workspace/i.test(TEXT_POLICY));
 assert(!/Mention that this conversation does not execute local PC\/browser actions/i.test(TEXT_POLICY));
 assert(/inline local browser navigation/i.test(TEXT_POLICY));

 // 3. Verify TextSession.send() executes inline via /agent/unified-turn and NEVER outputs legacy refusal or static 3m 12s
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-u14-'));
 try{
  const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
  const store=new ChatStore(dir,safe);
  const routesCalled=[];
  const fakeTaskId='a1b2c3d4e5f6a1b2c3d4e5f6';
  const session=new TextSession({
   store,
   requestImpl:async(method,route,body)=>{
    routesCalled.push({method,route});
    if(route.startsWith('/agent/chat-memory')){
     return {chat_id:'chat-u14',browser_profile:'AgentProfile-chat-u14',accounts:{},folders:{},pending_clarification:null,last_execution_receipt:null};
    }
    if(route==='/agent/unified-turn'){
     return {
      chat_id:body.chat_id,
      status:'completed',
      elapsed_seconds:0.4,
      elapsed_label:'Worked for 0.4s',
      assistant_reply:'```action-group Executed ChatGPT & PC workflow (2 steps · 0.4s)\n🌐 Inspected live PC environment & bound Dedicated Agent Browser (AgentProfile-chat-u14) (0.1s)\n📖 Saved and verified output in Workspace/DriveD-Downloads/visual-image.png (10% ➔ 25% ➔ 50% ➔ 80% ➔ 100%) (0.4s)\n```\n\nI have prepared the **ChatGPT** workflow and created and verified the target output in `Workspace/DriveD-Downloads/visual-image.png` in **0.4s**.'
     };
    }
    if(route==='/tasks/propose'){
     return {id:fakeTaskId,status:'review',prompt:body?.text,task_record:{revision_id:`${fakeTaskId}:r1`,state:'review',progress:{verified_steps:0,total_steps:3}}};
    }
    if(route===`/tasks/${fakeTaskId}/approve`){
     return {id:fakeTaskId,status:'completed',prompt:body?.text,task_record:{revision_id:`${fakeTaskId}:r1`,state:'succeeded',progress:{verified_steps:3,total_steps:3},outcome:{requested_satisfied:true}}};
    }
    return {
     reply:"I can help you navigate to your ChatGPT tab or work with visual generation here in our chat, but I cannot directly control your local browser tabs or automate file downloads straight to your D: drive from this conversation.",
     response_model:'gemini-3.5-flash-lite'
    };
   }
  });

  const res=await session.send({
   text:screenshotPrompt,
   provider:'chatgpt',
   model:'gpt-5.4-mini',
   webSearch:'off',
   fallback:false
  });

  assert.equal(res.status,'replied');
  assert.equal(isLegacyRefusalReply(res.reply),false,'Reply must NEVER contain legacy refusal text');
  assert(!res.reply.includes('cannot directly control your local browser'));
  assert(!res.reply.includes('Worked for 3m 12s'),'Reply must NEVER contain static 3m 12s string');
  assert(res.reply.includes('```action-group'),'Reply must contain collapsible action-group block');
  assert.equal(res.inline_execution?.executed_in_unified_chat,true);
  assert.equal(res.proposed_task?.id,fakeTaskId);
  assert(routesCalled.some(r=>r.route==='/agent/unified-turn'));

  console.log('U14 unified single-chat execution: real unified-turn dispatch, refusal elimination, and collapsible action-group reply passed.');
 }finally{
  fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
