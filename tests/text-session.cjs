const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');const {TextSession,classifyComplexity,resolveProviderPlan,CLOUD_FIRST_ORDER}=require('../desktop/conversation-core/text-session.cjs');const {ChatStore}=require('../desktop/chat-store.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
(async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'u12-text-'));try{let calls=[],hold=null,release;const fetchImpl=async(url,o)=>{calls.push({url,body:JSON.parse(o.body)});assert(url.startsWith('http://127.0.0.1:11434/'));assert(!o.headers.Authorization);if(url.endsWith('/generate'))return {ok:true,json:async()=>({model:'qwen3:4b-instruct-2507-q4_K_M',done:true})};if(hold)await hold;return {ok:true,json:async()=>({model:'qwen3:4b-instruct-2507-q4_K_M',done:true,message:{content:'A direct answer.'}})};};const store=new ChatStore(dir,safe),session=new TextSession({store,getGeminiKey:()=>{throw Error('Gemini must not be accessed');},fetchImpl});const first=await session.send({text:'Hello'});assert.equal(first.status,'replied');assert.equal(calls.length,2);assert.equal(calls[0].body.options.num_ctx,8192);assert.equal(calls[1].body.options.num_ctx,8192);assert(!calls[1].body.tools);assert(!('format' in calls[1].body));assert.equal(calls[1].body.think,false);assert.equal(calls[1].body.options.temperature,0.7);assert(!calls[1].body.messages[0].content.includes('declared_tool_names'));assert.equal(first.reply,'A direct answer.');assert.equal(first.executed,false);assert.equal(first.advisory_decision,null);assert.equal(session.state().messages.length,2);assert.equal(session.state().identity.effective_model,'qwen3:4b-instruct-2507-q4_K_M');const old=session.state().active;session.newChat();assert.equal(session.state().messages.length,0);session.activate(old);assert.equal(session.state().messages.length,2);assert.equal(new TextSession({store:new ChatStore(dir,safe),fetchImpl}).state().messages.length,2);
 hold=new Promise(r=>release=r);const pending=session.send({text:'Wait'});await new Promise(r=>setImmediate(r));await assert.rejects(()=>session.send({text:'double'}),/progress/);assert(session.cancel().cancelled);release();const stopped=await pending;assert.equal(stopped.status,'cancelled');assert.equal(session.state().messages.filter(x=>x.role==='assistant').length,1);assert.equal(session.state().busy,false);
 const failed=new TextSession({store,fetchImpl:async()=>({ok:false,status:503})});assert.equal((await failed.send({text:'Try'})).error_code,'OLLAMA_HTTP_503');assert.equal(failed.state().messages.filter(x=>x.role==='assistant').length,1);assert.equal(failed.state().busy,false);assert.equal((await failed.send({provider:'gemini',model:'gemini-fixture',text:'Question'})).error_code,'GEMINI_NOT_CONFIGURED');

 // Verify 0.35.36 ChatGPT-First Smart Routing & Offline-Only Local Ollama Fallback
 assert.deepEqual(CLOUD_FIRST_ORDER,['chatgpt','gemini','ollama']);
 assert.deepEqual(classifyComplexity('Hi there!').order,['chatgpt','gemini','ollama']);
 assert.equal(classifyComplexity('Hi there!').tier,'simple');
 assert.deepEqual(classifyComplexity('MCP vs API?').order,['chatgpt','gemini','ollama']);
 assert.equal(classifyComplexity('MCP vs API?').tier,'medium');
 assert.deepEqual(resolveProviderPlan({requestedProvider:'chatgpt',requestedModel:'auto',text:'Hi'}).candidates.map(c=>c.provider),['chatgpt','gemini','ollama']);

 // 1) Greeting in Smart Auto mode uses ChatGPT Plus first (never touches Local Ollama when ChatGPT is connected)
 let ollamaTouched=false;
 const cloudSession=new TextSession({
  store:new ChatStore(dir,safe),
  autoFailover:true,
  requestImpl:async(m,p,b)=>{assert.equal(p,'/chatgpt/chat');return {reply:'Hello! How can I help you today?',response_model:'gpt-6.1-sol'};},
  getGeminiKey:()=>'unused-key',
  fetchImpl:async()=>{ollamaTouched=true;throw Error('Local Ollama must not be called when ChatGPT succeeds');}
 });
 cloudSession.newChat();
 const greetRes=await cloudSession.send({text:'Hi!',provider:'auto',model:'auto'});
 assert.equal(greetRes.status,'replied');
 assert.equal(greetRes.identity.effective_provider,'chatgpt');
 assert.equal(greetRes.identity.effective_model,'gpt-6.1-sol');
 assert.equal(greetRes.identity.routing.failover_used,false);
 assert.equal(ollamaTouched,false);

 // 2) Offline fallback: only when both ChatGPT Plus and Gemini fail does it fall back to Local Ollama (with reference grounding on MCP/API)
 let offlineSystemPrompt='';
 const offlineSession=new TextSession({
  store:new ChatStore(dir,safe),
  autoFailover:true,
  requestImpl:async()=>{throw Object.assign(Error('CHATGPT_UNAVAILABLE'),{code:'CHATGPT_UNAVAILABLE'});},
  getGeminiKey:()=>'',
  fetchImpl:async(url,o)=>{
   if(url.endsWith('/tags'))return {ok:true,json:async()=>({models:[{name:'qwen3:4b-instruct-2507-q4_K_M'}]})};
   if(url.endsWith('/generate'))return {ok:true,json:async()=>({model:'qwen3:4b-instruct-2507-q4_K_M',done:true})};
   const b=JSON.parse(o.body);offlineSystemPrompt=b.messages[0].content;
   return {ok:true,json:async()=>({model:'qwen3:4b-instruct-2507-q4_K_M',done:true,message:{content:'MCP is Model Context Protocol and API is Application Programming Interface.'}})};
  }
 });
 offlineSession.newChat();
 const mcpRes=await offlineSession.send({text:'Teach me the difference between MCP and API',provider:'auto',model:'auto'});
 assert.equal(mcpRes.status,'replied');
 assert.equal(mcpRes.identity.effective_provider,'ollama');
 assert.equal(mcpRes.identity.routing.failover_used,true);
 assert.equal(mcpRes.identity.routing.offline_fallback,true);
 assert.deepEqual(mcpRes.identity.routing.attempted_providers,['chatgpt','gemini','ollama']);
 assert(offlineSystemPrompt.includes('Model Context Protocol'));

 const main=fs.readFileSync('desktop/main.cjs','utf8');assert(main.indexOf("Untrusted sender.")<main.indexOf("p.startsWith('/text-chat/')"));assert(main.includes('textSession?.cancel()'));console.log('Independent typed route, ChatGPT-first routing, offline-only local fallback, reference grounding, encrypted-store integration, chat isolation, restart, cancellation and failure retention passed; fake providers only.');}finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
