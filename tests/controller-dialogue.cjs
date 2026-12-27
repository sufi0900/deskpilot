const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs'),{ChatStore}=require('../desktop/chat-store.cjs');
const {taskRoute,simpleGoal,runObservationTask}=require('../desktop/conversation-core/task-controller.cjs');
const {recordOllamaMetrics}=require('../desktop/conversation-core/adapters.cjs');
const {configureAudit}=require('../desktop/audit-trace.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
test('reported open-and-read wording is a single read primitive',()=>{
 assert.deepEqual(simpleGoal('okay now can u open https://en.wikipedia.org/wiki/North_Korea and read it'),{kind:'read',url:'https://en.wikipedia.org/wiki/North_Korea'});
 assert.equal(simpleGoal('Open https://example.com and download it'),null);
 for(const s of ['yes','yes please','ok','ohk'])assert.equal(taskRoute(s,[{role:'assistant',text:'Would you like an explanation?',execution_receipt:{task_id:'a'.repeat(32)}}]).kind,'chat');
 assert.equal(taskRoute('what more u can do').kind,'capabilities');
});
for(const provider of ['gemini','ollama'])test(provider+' page follow-ups receive recorded evidence and anchors without execution',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-dialogue-'));const calls=[],bodies=[];let question='';const id='a'.repeat(32);
 const model=provider==='gemini'?'gemini-test':'qwen3:8b';
 const pageText='The infobox has separate fields: Emblem, and Anthem. The anthem field names the national song.';
 const requestImpl=async(m,p,b)=>{
  require('../desktop/backend-routes.cjs').assertAllowed(m,p);calls.push(p);
  if(p==='/controller/context')return {pages:[{url:'https://en.wikipedia.org/wiki/North_Korea',title:'North Korea',text:pageText,captured_at:1,text_truncated:true}],fresh:false};
  if(p==='/controller/status')return {receipt_version:'phase2-0.44.3',task_id:id,status:'observed',executed:false,assistant_reply:"I haven't saved a file for this request."};
  throw Error('Unexpected '+p);
 };
 const fetchImpl=async(url,opt)=>{
  const b=JSON.parse(opt.body);if(url.endsWith('/api/generate'))return {ok:true,json:async()=>({model,done:true})};
  bodies.push(b);const serialized=JSON.stringify(b);
  assert(serialized.includes(pageText));assert(serialized.includes('browser controller'));
  assert(!serialized.includes('General PC actions are paused during phase 1 recovery'));
  assert(serialized.includes('Recent dialogue anchors'));
  const answer=/why/i.test(question)?'The earlier request was to read the page, so no file was saved.':question==='ok'?'Anytime.':question==='ohk'?'Understood.':question==='yes'?'An emblem is a national symbol; an anthem is a national song.':'Emblem and Anthem are separate labels in the captured infobox. An emblem is a national symbol and an anthem is a national song.';
  return {ok:true,json:async()=>provider==='gemini'?{candidates:[{finishReason:'STOP',content:{parts:[{text:answer}]}}]}:{model,done:true,message:{content:answer}}};
 };
 try{
  const store=new ChatStore(dir,safe);store.load();
  for(let i=0;i<30;i++)store.append(store.list().active,{role:i%2?'assistant':'user',text:'Earlier discussion '+i+' '+('ordinary context '.repeat(18))});
  store.append(store.list().active,{role:'assistant',text:'I opened North Korea. Emblem Anthem...',execution_receipt:{task_id:id,status:'observed',receipt_version:'phase2-0.44.3'}});
  const session=new TextSession({store,getGeminiKey:()=>'test',requestImpl,fetchImpl});
  for(const text of ['can u further explain Emblem Anthem','Where did you save it?','why','ohk','yes','ok']){
   question=text;const r=await session.send({text,provider,model,webSearch:'off',archiveSearch:'off'});assert.equal(r.status,'replied',JSON.stringify(r));assert(!r.reply.includes('cannot open'));assert(!r.reply.includes('page interaction or file actions'));
   if(!text.startsWith('Where'))assert(r.context_coverage.omitted_messages>0);
  }
  assert.equal(calls.filter(p=>p==='/controller/start').length,0);assert.equal(calls.filter(p=>p==='/controller/action').length,0);assert.equal(bodies.length,5);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('unavailable compound task is blocked without asking a model or trying navigation',async()=>{
 const calls=[];const r=await runObservationTask({provider:'ollama',model:'qwen3:8b',text:'ok now Open ChatGPT, create an AI SEO image, and download it to D drive',chatId:'c',signal:new AbortController().signal,call:async(m,p,b)=>{calls.push(p);return p==='/controller/start'?{id:'task'}:b;},adapterOverride:{complete:async()=>{throw Error('Must not run');}}});
 assert.equal(r.status,'blocked');assert.deepEqual(calls,['/controller/start','/controller/finish']);
});
test('retry of an unavailable workflow reads status without creating another attempt',async()=>{
 const calls=[];const result=await runObservationTask({provider:'ollama',model:'test',text:'try again',taskId:'old',chatId:'c',signal:new AbortController().signal,call:async(m,p,b)=>{calls.push(p);return p==='/controller/get'?{status:'blocked',goal:'create image'}:{status:'blocked',executed:false};}});assert.equal(result.status,'blocked');assert.deepEqual(calls,['/controller/get','/controller/status']);
});
test('Ollama timing metrics distinguish loading and generation without content logging',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-metrics-'));try{
  const audit=configureAudit(dir);recordOllamaMetrics({load_duration:2000000000,prompt_eval_duration:500000000,eval_duration:3000000000,total_duration:5500000000,response:'private content'},'qwen3:8b');
  const row=audit.export().events.at(-1);assert.equal(row.model_load_ms,2000);assert.equal(row.generation_ms,3000);assert.equal(row.elapsed_ms,5500);assert(!JSON.stringify(row).includes('private content'));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
