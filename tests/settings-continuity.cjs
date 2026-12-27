const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const {ChatStore}=require('../desktop/chat-store.cjs');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {cleanTurnSettings,previousTurnSettings}=require('../desktop/conversation-core/turn-settings.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
const facts=body=>JSON.parse(body.messages[0].content.split('Current application runtime facts (fresh for this turn; supersede older conversation claims about settings):\n')[1].split('\n')[0]);
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-settings-'));let body;
 try{
  let store=new ChatStore(dir,safe),session;
  const options={omitCapabilityJson:true,enableAutoWebSearch:true,searchImpl:async()=>({query:'fixture',sources:[],contextText:''}),requestImpl:async(m,p,b)=>{body=b;return {reply:'Fixture answer',response_model:'fixture'};}};
  const start=()=>session=new TextSession({...options,store});start();
  const send=async(text,webSearch,extra={})=>{const r=await session.send({text,provider:'chatgpt',model:'fixture',webSearch,...extra});assert.equal(r.status,'replied');return facts(body);};
  let f=await send('Is search available?','auto');assert.equal(f.configuration_transition.previous_known,false);
  f=await send('and now?','off');let t=f.configuration_transition;
  assert.deepEqual(t.changes,[{field:'web_search',previous:'auto',current:'off'}]);
  assert.equal(t.previous.web_search,'auto');assert.equal(t.current.web_search,'off');assert(body.messages.some(m=>m.content==='Is search available?'));assert(body.messages.some(m=>m.content==='Fixture answer'));
  f=await send('What about now?','on');assert.equal(f.configuration_transition.previous.web_search,'off');assert.equal(f.configuration_transition.current.web_search,'on');
  f=await send('And now?','on');assert.deepEqual(f.configuration_transition.changes,[]);
  const old=store.list().active;
  // Reconstruct both session/store to prove persistence, not a session variable or lastIdentity.
  store=new ChatStore(dir,safe);start();f=await send('same question','off');assert.equal(f.configuration_transition.previous.web_search,'on');
  session.newChat();f=await send('and now?','off');assert.equal(f.configuration_transition.previous_known,false);
  session.activate(old);f=await send('Try this configuration','auto',{model:'different-model',tone:'friendly',modality:'voice_note'});
  assert.deepEqual(f.configuration_transition.changes.map(c=>c.field).sort(),['model','tone','web_search','modality'].sort());
  // Old unannotated chats cannot acquire fabricated settings from preferences or older messages.
  const sample=store.history(old).messages.find(m=>m.runtime_context).runtime_context;
  assert.equal(previousTurnSettings([{role:'user',runtime_context:sample},{role:'user',text:'legacy'}]),null);
  assert.equal(cleanTurnSettings({...sample,provider:'unknown'}),null);
  const clean=store.validateMessages([{role:'user',text:'x',runtime_context:{...sample,permission:'all',key:'secret'}}])[0];assert(!JSON.stringify(clean).includes('secret'));assert(!clean.runtime_context.permission);
  // Cancellation records a submitted turn but is not an answer or successful operation.
  const pending=session.send({text:'Stop this','provider':'chatgpt',model:'fixture',webSearch:'off'});session.cancel();assert.equal((await pending).status,'cancelled');
  assert.equal(store.history(old).messages.at(-1).role,'user');
  console.log('Settings continuity: auto/off/on and unchanged modes, short follow-up context, restart, per-chat isolation, model/tone/modality changes, legacy unknown, metadata whitelist and cancelled-turn boundaries passed (fixtures; no semantic qualification).');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
