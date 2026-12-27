const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {ollamaAdapter,geminiAdapter}=require('../desktop/conversation-core/adapters.cjs');
const {textTransport}=require('../desktop/conversation-core/text-transport.cjs');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
const json=d=>({ok:true,json:async()=>d});
(async()=>{
 let body;
 const ollama=ollamaAdapter({ordinaryText:true,fetchImpl:async(u,o)=>{body=JSON.parse(o.body);return json({model:'qwen3:4b',done:true,done_reason:'stop',message:{thinking:'private reasoning',content:'Hello.'}});}});
 const answer=await ollama.complete({model:'qwen3:4b',messages:[]});assert.equal(body.think,false);assert.equal(answer.output.reply,'Hello.');assert(!JSON.stringify(answer).includes('private reasoning'));
 const inline=ollamaAdapter({ordinaryText:true,fetchImpl:async()=>json({model:'qwen3:4b',done:true,message:{content:'<think>private</think>Hello.'}})});
 assert.equal((await inline.complete({model:'qwen3:4b',messages:[]})).output.reply,'Hello.');
 const truncated=ollamaAdapter({ordinaryText:true,fetchImpl:async()=>json({model:'qwen3:4b',done:true,done_reason:'length',message:{content:'partial'}})});
 await assert.rejects(()=>truncated.complete({model:'qwen3:4b',messages:[]}),e=>e.code==='OLLAMA_OUTPUT_LIMIT'&&e.partial_reply==='partial');
 let node=0,chromium=0;
 const transport=textTransport({nodeFetch:async()=>{node++;return 'node';},chromiumFetch:async(u,o)=>{chromium++;assert.equal(o.credentials,'omit');assert.equal(o.redirect,'error');return 'chromium';}});
 assert.equal(await transport('https://generativelanguage.googleapis.com/v1beta/models/test',{}),'chromium');
 assert.equal(await transport('http://127.0.0.1:11434/api/chat',{}),'node');assert.equal(node,1);assert.equal(chromium,1);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-switch-'));let otherCalls=0;
 try{
  const store=new ChatStore(dir,safe);
  const session=new TextSession({store,autoFailover:true,searchImpl:async()=>({query:'fixture',sources:[{url:'https://example.com/reference',title:'Fixture source'}],contextText:'Retrieved reference fact.'}),getGeminiKey:()=>'synthetic-key',requestImpl:async()=>{otherCalls++;throw Error('wrong provider');},fetchImpl:async(u,o)=>{
   if(u.includes('googleapis.com')){body=JSON.parse(o.body);return json({modelVersion:'gemini-fixture',candidates:[{finishReason:'STOP',content:{parts:[{text:'Hello from Gemini.'}]}}]});}
   const b=JSON.parse(o.body);return json({model:b.model,done:true,message:{thinking:'private',content:'Hello from Ollama.'}});
  }});
  const g=await session.send({text:'Hi',provider:'gemini',model:'gemini-fixture',webSearch:'off',fallback:false});assert.equal(g.status,'replied');assert.equal(g.identity.effective_provider,'gemini');assert(!body.tools);
  const o=await session.send({text:'Hi',provider:'ollama',model:'qwen3:4b',webSearch:'off',fallback:false});assert.equal(o.reply,'Hello from Ollama.');assert.equal(otherCalls,0);
  for(const provider of ['gemini','ollama']){
   const researched=await session.send({text:'Research this topic',provider,model:provider==='gemini'?'gemini-fixture':'qwen3:4b',webSearch:'on',fallback:false});
   assert.equal(researched.status,'replied');assert.equal(researched.identity.effective_provider,provider);assert.equal(researched.sources[0].url,'https://example.com/reference');
  }
  for(const status of [400,429]){
   let attempts=0;
   const adapter=geminiAdapter({key:'synthetic-key',ordinaryText:true,webSearch:true,strictModel:true,fetchImpl:async()=>{attempts++;return {ok:false,status,text:async()=>JSON.stringify({error:{status:'RESOURCE_EXHAUSTED',message:'quota for synthetic-key',details:[{retryDelay:'60s'}]}})};}});
   await assert.rejects(()=>adapter.complete({model:'gemini-fixture',messages:[]}),e=>{assert.equal(e.code,'GEMINI_HTTP_'+status);assert.equal(e.diagnostic.retry_delay,'60s');assert(!JSON.stringify(e.diagnostic).includes('synthetic-key'));return true;});assert.equal(attempts,1);
  }
  const failSession=new TextSession({store,getGeminiKey:()=>'synthetic-key',requestImpl:async()=>{otherCalls++;},fetchImpl:async()=>{throw Object.assign(Error('private network text'),{cause:Object.assign(Error('secret'),{code:'ENOTFOUND'})});}});
  const fail=await failSession.send({text:'Hi',provider:'gemini',model:'gemini-fixture',webSearch:'off',fallback:false});assert.equal(fail.error_code,'GEMINI_CONNECTION_FAILED');assert.equal(fail.diagnostic.errors[1].code,'ENOTFOUND');assert(!JSON.stringify(fail).includes('private network text'));assert.equal(otherCalls,0);
  let catalogCalls=0;const models=new TextSession({store,requestImpl:async()=>{catalogCalls++;await new Promise(r=>setTimeout(r,5));return {models:[{slug:'fixture'}]};},fetchImpl:async()=>json({models:[]})});
  await Promise.all([models.models(),models.models(),models.models()]);await models.models();assert.equal(catalogCalls,1);
  const chatgpt=new TextSession({store,requestImpl:async()=>({reply:'ChatGPT still works.',response_model:'fixture'}),fetchImpl:async()=>{throw Error('must not call');}});
  assert.equal((await chatgpt.send({text:'Hi',provider:'chatgpt',model:'fixture',webSearch:'off',fallback:false})).reply,'ChatGPT still works.');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 console.log('Provider switcher: pinned Gemini/Ollama, hidden reasoning, no silent tool retry, safe diagnostics, transport routing, catalog deduplication and ChatGPT preservation passed (fixtures only).');
})().catch(e=>{console.error(e);process.exitCode=1;});
