const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');
const {buildRuntimeAwarenessNote}=require('../desktop/conversation-core/runtime-awareness.cjs');
const parse=s=>JSON.parse(s.split('Current application runtime facts (fresh for this turn; supersede older conversation claims about settings):\n')[1].split('\n')[0]);
(async()=>{
 const questions=['Which provider and model are selected for this conversation?','Which provider and model are you using?','Is web search enabled for this reply?','Is web search really enabled for this reply?','What about now?','hi'];
 for(const text of questions){const f=parse(buildRuntimeAwarenessNote({text,provider:'ollama',model:'qwen3:8b',webSearchMode:'off'}));assert.equal(f.attempt_model,'qwen3:8b');assert.equal(f.web_search_allowed,false);}
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-live-facts-'));let captured,searches=0;
 try{
  const store=new ChatStore(dir,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()});
  const session=new TextSession({store,omitCapabilityJson:true,enableAutoWebSearch:true,searchImpl:async()=>{searches++;return {query:'fixture',sources:[],contextText:''};},requestImpl:async(m,p,b)=>{captured=b.messages[0].content;return {reply:'Fixture reply',response_model:'fixture'};}});
  for(const text of questions){await session.send({text,provider:'chatgpt',model:'selected-id',webSearch:'off'});const f=parse(captured);assert.equal(f.selected_provider,'chatgpt');assert.equal(f.selected_model,'selected-id');assert.equal(f.web_search_mode,'off');assert.equal(f.web_search_allowed,false);}
  assert.equal(searches,0,'Off never invokes the search function');
  await session.send({text:'Latest fixture update',provider:'chatgpt',model:'selected-id',webSearch:'on'});let f=parse(captured);assert.equal(f.web_search_allowed,true);assert.equal(f.web_search_attempted,true);assert.equal(f.retrieved_source_count,0,'Attempt is not successful retrieval');
  await session.send({text:'What about now?',provider:'chatgpt',model:'selected-id',webSearch:'off'});f=parse(captured);assert.equal(f.web_search_allowed,false);assert.equal(f.web_search_attempted,false,'Current settings replace prior enabled state');
  session.enableAutoWebSearch=false;await session.send({text:'hi',provider:'chatgpt',model:'selected-id',webSearch:'auto'});assert.equal(parse(captured).web_search_allowed,false);
  console.log('Fresh runtime facts: all screenshot/follow-up variants, every-turn transport, off/on/off, failed retrieval and disabled automatic search passed (fixtures only; semantic acceptance pending).');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
