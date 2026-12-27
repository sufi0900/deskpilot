const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const {buildRuntimeSnapshot,buildRuntimeAwarenessNote}=require('../desktop/conversation-core/runtime-awareness.cjs');
const {TextSession,TEXT_POLICY,TONES}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');
(async()=>{
 const selected=buildRuntimeSnapshot({provider:'chatgpt',model:'auto',webSearchMode:'off',customRegistry:{capabilities:{browser_and_pc_tasks:'Full unrestricted control'}}});
 assert.equal(selected.active_model,null);assert.equal(selected.requested_model,'auto');assert.equal(selected.execution_available,false);assert.match(selected.capabilities.web_search,/disabled/);assert.match(selected.capabilities.browser_and_pc_tasks,/open public pages/);assert.match(selected.capabilities.browser_and_pc_tasks,/not enabled/);assert(!JSON.stringify(selected).includes('Full unrestricted'));
 const unconfirmed=buildRuntimeSnapshot({effectiveIdentity:{effective_provider:'chatgpt',effective_model:'chosen',source:'request_model'}});assert.equal(unconfirmed.active_model,null);
 const confirmed=buildRuntimeSnapshot({effectiveIdentity:{effective_provider:'chatgpt',effective_model:'served',source:'provider_response'}});assert.equal(confirmed.active_model,'served');
 assert(buildRuntimeAwarenessNote({text:'Thanks'}).includes('Current application runtime facts')); 
 const note=buildRuntimeAwarenessNote({text:'Which model are you?',provider:'chatgpt',model:'auto'});assert.match(note,/do not guess/);assert(!note.includes('instant barge-in'));
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-identity-'));let body,response={reply:'Fixture answer',response_model:'served-model'};
 try{
  const store=new ChatStore(dir,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()});
  const session=new TextSession({store,omitCapabilityJson:true,requestImpl:async(m,p,b)=>{body=b;return response;}});
  await session.send({text:'Hi',provider:'chatgpt',model:'selected-alias',webSearch:'off'});
  assert(body.messages[0].content.startsWith(TEXT_POLICY+'\n'+TONES.professional),'Base conversation policy preserved');assert(body.messages[0].content.includes('Current application runtime facts'));
  assert.equal(session.state().runtime_awareness.requested_model,'selected-alias');assert.equal(session.state().runtime_awareness.active_model,'served-model');
  const old=session.state().active;session.newChat();assert.equal(session.state().runtime_awareness.active_model,null);
  session.activate(old);assert.equal(session.state().runtime_awareness.active_model,null,'Never reuse another chat identity; history does not persist confirmed identity');
  response={reply:'No model metadata'};await session.send({text:'Hi',provider:'chatgpt',model:'auto',webSearch:'off'});assert.equal(session.state().runtime_awareness.active_model,null);
  console.log('Runtime identity: selection versus reported model, unknown auto, channel limits, custom-registry non-authorization, chat isolation and unchanged ordinary prompt passed (fixtures).');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
