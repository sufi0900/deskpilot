const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');
const {isLegacyRefusalReply,stripLegacyRefusalSentences}=require('../desktop/conversation-core/durable-work.cjs');
const {shouldSearchWeb}=require('../desktop/conversation-core/web-search.cjs');

(async()=>{
 // 1. Verify all 4 exact refusal strings from the founder's transcript are caught and stripped
 const founderRefusals=[
  "I can help you navigate to your ChatGPT tab or work with visual generation here in our chat, but I cannot directly control your local browser tabs or automate file downloads straight to your D: drive from this conversation.",
  "Yes, the previous step is complete, but as I mentioned, I cannot directly control your local browser or download files to your D: drive from this conversation.",
  "Browser & File Operations: I cannot directly open your browser, navigate to Gemini, generate videos, download files to your C: drive, or upload files to your YouTube channel from this conversation.",
  "I can't run local browser actions or control your computer directly from this conversation. To do that, you can switch over to the Tasks workspace where I have access to browser navigation and file operations."
 ];
 for(const sample of founderRefusals){
  assert.equal(isLegacyRefusalReply(sample),true,`Must detect refusal: ${sample.slice(0,50)}`);
  const stripped=stripLegacyRefusalSentences(sample);
  assert(!/cannot directly control|cannot directly open|switch over to the Tasks workspace/i.test(stripped));
 }

 // 2. Verify typo-tolerant live search ("can u do a live searhc about chatgpt latest model")
 const searchCheck=shouldSearchWeb('can u do a live searhc about chatgpt latest model',[],'auto');
 assert.equal(searchCheck.shouldSearch,true,'Typo "live searhc" must still trigger live web search');

 // 3. Verify "have u complted" follow-up turn uses chatMemory.last_execution_receipt and never emits a refusal
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-u15-'));
 try{
  const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
  const store=new ChatStore(dir,safe);
  let clonedPair=null;
  const session=new TextSession({
   store,
   requestImpl:async(method,route,body)=>{
    if(route.startsWith('/agent/chat-memory/clone')){
     clonedPair=body;
     return {source_chat_id:body.source_chat_id,sibling_chat_id:body.new_chat_id};
    }
    if(route.startsWith('/agent/chat-memory')){
     return {
      chat_id:store.list().active,
      browser_profile:`AgentProfile-${store.list().active}`,
      browser_preference:'personal_chrome',
      accounts:{youtube_channel:'AI Creator Hub'},
      folders:{drive_d:'Workspace/DriveD-Downloads'},
      pending_clarification:{original_prompt:'open chatgpt and create visual',questions:[{field:'topic',question:'What visual topic should I generate in ChatGPT?'}]},
      last_execution_receipt:{
       status:'waiting_for_clarification',
       elapsed_label:'Worked for 0.3s',
       assistant_reply:'Prepared Drive D download folder.',
       clarifications_needed:[{field:'topic',question:'What visual topic should I generate in ChatGPT?'}]
      }
     };
    }
    return {
     reply:'Yes, the previous step is complete, but as I mentioned, I cannot directly control your local browser or download files to your D: drive from this conversation.',
     response_model:'gemini-3.5-flash-lite'
    };
   }
  });

  const statusReply=await session.send({text:'have u complted',provider:'chatgpt',model:'gpt-5.4-mini',webSearch:'off',fallback:false});
  assert.equal(statusReply.status,'replied');
  assert(!statusReply.reply.includes('cannot directly control your local browser'),'Status follow-up must never repeat browser refusal');
  assert(statusReply.reply.includes('What visual topic should I generate in ChatGPT?'),'Status follow-up must report actual pending clarification from chat memory');

  // 4. Verify 1-click sibling chat cloning (/text-chat/clone)
  const originalId=session.state().active;
  const afterClone=await session.route('POST','/text-chat/clone',{id:originalId});
  assert.notEqual(afterClone.active,originalId,'Cloned sibling chat must become active');
  assert.equal(clonedPair.source_chat_id,originalId);
  assert.equal(clonedPair.new_chat_id,afterClone.active);
  assert(afterClone.chats.some(c=>c.id===afterClone.active&&/Sibling/i.test(c.title)),'Cloned chat title must indicate Sibling');

  // 5. Verify DurableWorkService bar is removed from above modern-chat-composer in dist/app.js
  const appJs=fs.readFileSync('dist/app.js','utf8');
  assert(!appJs.includes('_.default.createElement(DWS,{call:e,chatId:l?.active||null'),'DWS bar must not be rendered above modern-chat-composer');
  assert(appJs.includes('Clone sibling'),'dist/app.js must include Clone sibling button');

  // 6. Verify CMD log silence for /agent/unified-progress and Local Ollama warmup caching + option alignment
  const mainCjs=fs.readFileSync('desktop/main.cjs','utf8');
  assert(mainCjs.includes('!/^\\/agent\\/(unified-progress|chat-memory)/.test(p)'),'main.cjs must silence /agent/unified-progress from CMD trace logs');
  let ollamaGenCalls=0,ollamaChatCalls=0,genOpts=null,chatOpts=null;
  const ollamaSession=new TextSession({
   store,
   ollamaNumCtx:4096,
   fetchImpl:async(url,opts)=>{
    const b=JSON.parse(opts.body);
    if(url.endsWith('/api/generate')){ollamaGenCalls++;genOpts=b.options;return {ok:true,json:async()=>({model:b.model,done:true})};}
    if(url.endsWith('/api/chat')){ollamaChatCalls++;chatOpts=b.options;return {ok:true,json:async()=>({model:b.model,done:true,done_reason:'stop',message:{content:'I can help with conversation, web search, and PC tasks.'}})};}
    return {ok:true,json:async()=>({})};
   }
  });
  const t1=await ollamaSession.send({text:'hi',provider:'ollama',model:'qwen3:8b',webSearch:'off',fallback:false});
  const t2=await ollamaSession.send({text:'what u can do',provider:'ollama',model:'qwen3:8b',webSearch:'off',fallback:false});
  assert.equal(t1.status,'replied');
  assert.equal(t2.status,'replied');
  assert.equal(ollamaGenCalls,1,'Second consecutive turn with same Ollama model must skip redundant warmup (/api/generate)');
  assert.equal(ollamaChatCalls,2,'Both turns must execute /api/chat');
  assert.deepEqual(genOpts,chatOpts,'Warmup and chat options must match identically so Ollama never reloads the KV cache');

  console.log('U15 real unified agent (Node): refusal stripping on all 4 transcript cases, typo-tolerant search, truthful status follow-up, sibling chat cloning, and clean UI verified.');
 }finally{
  fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
