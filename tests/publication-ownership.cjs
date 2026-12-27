const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const {ConversationService}=require('../desktop/conversation-core/service.cjs');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');
const tick=()=>new Promise(r=>setImmediate(r));
async function within(p,ms=250){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Cancelled turn did not settle independently of provider')),ms);})]);}finally{clearTimeout(timer);}}
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
(async()=>{
 // A transport that ignores AbortSignal must not own the application turn lifecycle.
 for(const provider of ['chatgpt','gemini','ollama']){
  const d=deferred(),controller=new AbortController();
  const service=new ConversationService({adapters:[{id:provider,complete:()=>d.promise}],catalog:{snapshot:()=>({})},policy:'Fixture policy',responseSchema:{},validateOutput:v=>typeof v.reply==='string'});
  const pending=service.turn({provider,model:'fixture',text:'hello',session_id:'s',chat_id:'c',turn_id:'1',signal:controller.signal});
  await tick();controller.abort();
  const stopped=await within(pending);assert.equal(stopped.error_code,'CONVERSATION_CANCELLED');
  d.resolve({provider,model:'fixture',output:{reply:'Late answer'}});await tick();
 }
 // Deadline must settle even when the transport never resolves; a later rejection is consumed.
 const timeoutTransport=deferred();
 const timeoutService=new ConversationService({adapters:[{id:'chatgpt',complete:()=>timeoutTransport.promise}],catalog:{snapshot:()=>({})},policy:'Fixture',responseSchema:{},validateOutput:()=>true});
 const timed=await within(timeoutService.turn({provider:'chatgpt',model:'fixture',text:'hello',session_id:'s',chat_id:'c',turn_id:'deadline',timeout_ms:1000}),1800);
 assert.equal(timed.error_code,'CONVERSATION_TIMEOUT');
 timeoutTransport.resolve(Promise.reject(Error('Late transport failure')));await tick();
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-publisher-'));
 try{
  const store=new ChatStore(dir,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()});
  const requests=[];
  const session=new TextSession({store,requestImpl:async()=>{const d=deferred();requests.push(d);return d.promise;}});
  const first=session.send({text:'Old question',provider:'chatgpt',model:'fixture',webSearch:'off'});await tick();
  await assert.rejects(()=>session.send({text:'Duplicate'}),/progress/);
  session.cancel();
  const next=session.send({text:'New question',provider:'chatgpt',model:'fixture',webSearch:'off'});await tick();
  await within(first);assert.equal(session.state().busy,true,'Old cleanup must not clear the new owner');
  requests[1].resolve({reply:'Current answer',response_model:'fixture'});
  assert.equal((await next).status,'replied');
  requests[0].resolve({reply:'Stale answer',response_model:'fixture'});await tick();
  assert.deepEqual(session.state().messages.filter(m=>m.role==='assistant').map(m=>m.text),['Current answer']);
  assert.equal(session.state().identity.effective_model,'fixture');assert.equal(session.state().busy,false);
  // Cancellation followed by chat navigation must never publish in either chat.
  const old=session.state().active;
  const cancelled=session.send({text:'Switch away',provider:'chatgpt',model:'fixture',webSearch:'off'});await tick();session.cancel();
  const fresh=session.newChat().active;await within(cancelled);requests[2].resolve({reply:'Wrong chat answer',response_model:'fixture'});await tick();
  assert.equal(session.state().active,fresh);assert.equal(session.state().messages.length,0);
  session.activate(old);assert.equal(session.state().messages.filter(m=>m.role==='assistant').length,1);
  console.log('Publication ownership: provider-independent cancellation, duplicate rejection, new-turn ownership, late-result suppression and chat isolation passed (fixtures only).');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
