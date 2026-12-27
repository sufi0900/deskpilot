const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {TextSession,TEXT_POLICY,TONES}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');
const {localGuidance}=require('../desktop/conversation-core/local-guidance.cjs');
const {searchWeb}=require('../desktop/conversation-core/web-search.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-preferences-'));let body,chatBody;
 try{
  const store=new ChatStore(dir,safe),session=new TextSession({store,omitCapabilityJson:true,searchImpl:async()=>({query:'fixture',sources:[{title:'Official announcement',url:'https://example.com/announcement',snippet:'Version C became available on 1 October.'}],contextText:'Original cloud grounding.'}),requestImpl:async(m,p,b)=>{chatBody=b;return {reply:'Cloud reply.',response_model:'cloud-fixture'};},getGeminiKey:()=>'fixture',fetchImpl:async(u,o)=>{
   body=JSON.parse(o.body);
   return {ok:true,json:async()=>u.includes('googleapis.com')?{modelVersion:'gemini-fixture',candidates:[{finishReason:'STOP',content:{parts:[{text:'Gemini reply.'}]}}]}:{model:body.model,done:true,done_reason:'stop',message:{content:'Local reply.'}}};
  }});
  const old=session.state().active;assert.equal(session.state().preferences.provider,'auto');
  await session.send({text:'Hi',provider:'gemini',model:'gemini-fixture',tone:'friendly',webSearch:'off',fallback:false});
  const firstPrefs=session.state().preferences;assert.equal(firstPrefs.provider,'gemini');
  const second=session.newChat().active;assert.equal(session.state().preferences.provider,'auto');
  await session.send({text:'Hi',provider:'chatgpt',model:'cloud-fixture',tone:'professional',webSearch:'off',fallback:false});
  assert(chatBody.messages[0].content.startsWith(TEXT_POLICY+'\n'+TONES.professional));assert(chatBody.messages[0].content.includes('Current application runtime facts'));
  session.activate(old);assert.deepEqual(session.state().preferences,firstPrefs);
  session.activate(second);assert.equal(session.state().preferences.provider,'chatgpt');
  assert.equal(new ChatStore(dir,safe).preferences(old).model,'gemini-fixture');
  await session.send({text:'Latest version?',provider:'ollama',model:'qwen3:4b',tone:'professional',webSearch:'on',fallback:false});
  assert(body.messages[0].content.includes('Local conversation guidance'));assert(body.messages[0].content.includes('not full-page reads'));assert(body.messages[0].content.includes('Version C became available'));assert(!body.messages[0].content.includes('Original cloud grounding.'));
  assert.equal(session.state().preferences.model,'qwen3:4b');
  assert.throws(()=>store.savePreferences(old,{...firstPrefs,provider:'invalid'}));
  assert(!localGuidance({searchActive:true,result:{sources:[]}}).includes('verified facts clearly'));
  const html=Array.from({length:6},(_,i)=>`<a class="result__a" href="https://example.com/${i}">Web ${i}</a><div class="result__snippet">fixture excerpt</div>`).join('');
  const rss='<item><title>News item</title><link>https://news.example.com/article</link><description>fixture news excerpt</description></item>';
  const fake=async u=>({ok:true,text:async()=>u.includes('news.google')?rss:html,json:async()=>({query:{search:[]}})});
  const ordinary=await searchWeb('fixture',{fetchImpl:fake,useCache:false});assert(!ordinary.sources.some(s=>s.title==='News item'));
  const balanced=await searchWeb('fixture',{fetchImpl:fake,useCache:false,balanced:true});assert(balanced.sources.some(s=>s.title==='News item'));
  console.log('Per-chat preferences survive navigation/restart; local guidance isolated from unchanged cloud prompt; balanced local result coverage passed (fixtures only).');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
