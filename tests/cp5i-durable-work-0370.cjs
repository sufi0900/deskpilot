const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {
 detectTaskProposalIntent,
 summarizeDurableTask,
 proposeDurableTask,
 reviseDurableTask,
 approveDurableTask,
 pollDurableTask,
 stopDurableTask
}=require('../desktop/conversation-core/durable-work.cjs');

(async()=>{
 // 1. Intent boundary checks: capability questions must not trigger task proposals
 assert.equal(detectTaskProposalIntent('Can you open browsers?').isTaskProposal,false);
 assert.equal(detectTaskProposalIntent('What is the status of my task?').isTaskProposal,false);
 assert.equal(detectTaskProposalIntent('Create a folder named Projects, write Projects/notes.txt with Hello, then read it back').isTaskProposal,true);
 assert.equal(detectTaskProposalIntent('Open https://example.com and read the page').isTaskProposal,true);

 // 2. Desktop main.cjs route gate check for POST /tasks/propose
 const src=fs.readFileSync('desktop/main.cjs','utf8');
 const block=src.slice(src.indexOf('const routes='),src.indexOf('app.whenReady()'));
 const calls=[];
 const taskId='c'.repeat(24);
 const ctx=vm.createContext({
  endpoint:'http://127.0.0.1:8776',
  token:'fixture-token',
  chatStore:null,
  AbortSignal,
  Buffer,
  trace:()=>{},
  fetch:async(url,init)=>{calls.push({url,init});return {status:200,headers:{get:()=>null}};},
  decodeResponse:async()=>({
   id:taskId,
   status:'review',
   plan:{summary:'Create folder and verify note',steps:[{tool:'folder.create',target:'Projects'},{tool:'file.write',target:'Projects/notes.txt',text:'Hello'},{tool:'file.read',target:'Projects/notes.txt',text:'Hello'}]},
   task_record:{schema_version:1,task_id:taskId,revision_id:taskId+':r1',state:'waiting',progress:{verified_steps:0,total_steps:3},outcome:{requested_satisfied:false},cancellation:{requested:false},reconciliation_required:false}
  })
 });
 vm.runInContext(block+'\nglobalThis.testRequest=request;',ctx);

 const proposed=await proposeDurableTask({
  call:ctx.testRequest,
  text:'Create a folder named Projects, write Projects/notes.txt with Hello, then read it back',
  model:'auto',
  chatId:'chat-1',
  modality:'voice_call'
 });
 assert.equal(proposed.id,taskId);
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'http://127.0.0.1:8776/tasks/propose');

 const s1=summarizeDurableTask(proposed);
 assert.equal(s1.is_verified_closed,false);
 assert.ok(s1.headline.includes('Waiting for approval'));

 // Simulate completed & verified task state
 const completed={
  ...proposed,
  status:'completed',
  task_record:{
   ...proposed.task_record,
   state:'succeeded',
   progress:{verified_steps:3,total_steps:3},
   outcome:{requested_satisfied:true}
  }
 };
 const s2=summarizeDurableTask(completed);
 assert.equal(s2.is_verified_closed,true);
 assert.ok(s2.headline.includes('Verified & closed'));

 // Verify UI wiring in TextConversation.jsx
 const ui=fs.readFileSync('ui/TextConversation.jsx','utf8');
 assert(ui.includes('DurableWorkService'));
 assert(ui.includes('taskId:taskSelections[data?.active]||null'));
 console.log('CP5i durable work service: intent boundary, /tasks/propose route gate, revision summary, verified closure, and Assistant UI wiring passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
