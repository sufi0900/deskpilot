const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');const {ChatStore}=require('../desktop/chat-store.cjs');const {VERSION}=require('../desktop/conversation-core/task-controller.cjs');const {assertAllowed}=require('../desktop/backend-routes.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
for(const modality of ['text','voice_note','voice_call'])for(const provider of ['gemini','ollama','chatgpt'])test(`${modality} ${provider} task and follow-up`,async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-phase2-'));let count=0;const calls=[];let receipt;
 const action=()=>{count++;return {points:[]};};
 const requestImpl=async(m,p,b)=>{
  assertAllowed(m,p);calls.push(p);
  if(p==='/chatgpt/chat')return {reply:JSON.stringify(action())};
  if(p==='/controller/phase')return {active:true};
  if(p==='/controller/start')return {id:'11111111111111111111111111111111'};
  if(p==='/controller/action')return {url:'https://example.com',title:'Example',text:'Sample'};
  if(p==='/controller/finish'){receipt={receipt_version:VERSION,task_id:'11111111111111111111111111111111',status:b.status,provider,model:provider==='gemini'?'gemini-test':'test',executed:true,requested_satisfied:false,assistant_reply:'Observed Example. No saved artifact.'};return receipt;}
  if(p==='/controller/status')return {...receipt,assistant_reply:b.file_query?'No verified saved artifact.':'Recorded task: observed.'};
  throw Error('Unexpected endpoint '+p);
 };
 const fetchImpl=async(url,opts)=>{const content=JSON.stringify(action());return {ok:true,json:async()=>provider==='gemini'?{candidates:[{finishReason:'STOP',content:{parts:[{text:content}]}}]}:{model:'test',done:true,message:{content}}};};
 try{
  const session=new TextSession({store:new ChatStore(dir,safe),getGeminiKey:()=>'test',requestImpl,fetchImpl});
  const settings={provider,model:provider==='gemini'?'gemini-test':'test',webSearch:'off',archiveSearch:'off',modality};
  const r=await session.send({...settings,text:'Read https://example.com'});
  assert.equal(r.status,'replied');assert.equal(r.identity.effective_provider,provider);assert.equal(r.inline_execution.task_id,'11111111111111111111111111111111');assert.equal(r.modality,modality);assert.equal(r.inline_execution.requested_satisfied,false);
  assert.equal(session.store.history(session.store.list().active).messages.at(-1).execution_receipt.task_id,'11111111111111111111111111111111');
  const status=await session.send({...settings,text:'continue'});assert.equal(status.reply,'Recorded task: observed.');
  const file=await session.send({...settings,text:'Where did you save it?'});assert.equal(file.reply,'No verified saved artifact.');
  assert.equal(calls.filter(p=>p==='/controller/start').length,1);assert.equal(count,1);assert(!calls.some(p=>p.startsWith('/tasks/')||p==='/agent/unified-turn'));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('unsupported backend receipt cannot claim success',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-old-'));try{
  const session=new TextSession({store:new ChatStore(dir,safe),requestImpl:async()=>({assistant_reply:'I downloaded it'})});
  const r=await session.send({text:'Where did you save it?',provider:'gemini',model:'gemini-test',webSearch:'off'});assert(r.reply.includes('EXECUTION_REQUEST_FAILED'));assert(!r.reply.includes('downloaded it'));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
