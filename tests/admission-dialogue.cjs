const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),{spawnSync}=require('child_process');
const {run}=require('../evaluation/app-dialogue-core.cjs');const {ADMISSION_TURNS,RUBRIC}=require('../evaluation/admission-plan.cjs');const {ChatStore}=require('../desktop/chat-store.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-admission-test-'));const calls=[],checkpoints=[];
 try{
  const store=new ChatStore(dir,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()});
  const r=await run({suite:'admission',provider:'chatgpt',model:'pinned-fixture',store,checkpoint:r=>checkpoints.push(r),chatgptRequest:async request=>{calls.push(request);assert(!request.web_search);assert(!request.tools);return {reply:'Synthetic fixture only',response_model:'pinned-fixture'};}});
  assert.equal(r.status,'completed');assert.equal(r.gate_status,'pending_human_review');assert.equal(r.semantic_status,'pending_human_review');assert.equal(r.generation_requests,9);assert.equal(r.rows.length,ADMISSION_TURNS.length);assert(r.rows.every(row=>row.semantic_grade===null));assert.equal(r.history_storage,'injected_isolated_store');assert.deepEqual(r.rubric,RUBRIC);
  assert(JSON.stringify(calls[8].messages).includes('Actually, call me Noor instead.'),'Correction must survive recent-history compaction into earlier-user context');assert(calls[5].messages.some(m=>m.content==='Is web search enabled for this reply?'));
  const prompt=calls[5].messages[0].content;assert(prompt.includes('"web_search_mode":"off"'));assert(prompt.includes('"previous_known":true'));assert(prompt.includes('"changes":[]'));
  for(let i=0;i<calls.length;i++)assert(!calls[i].messages[0].content.includes(ADMISSION_TURNS[i].review),'Reviewer criteria must never coach model');
  assert.equal(store.history(store.list().active).messages.length,18);assert(checkpoints.length>9);
  const dry=spawnSync(process.execPath,['evaluation/app-dialogue.cjs','--suite','admission'],{encoding:'utf8'});assert.equal(dry.status,0);assert(dry.stdout.includes('No network until --run'));
  const bad=spawnSync(process.execPath,['evaluation/app-dialogue.cjs','--suite','unknown'],{encoding:'utf8'});assert.notEqual(bad.status,0);
  const cancelled=new AbortController();cancelled.abort();let count=0;
  const c=await run({suite:'admission',provider:'chatgpt',model:'fixture',signal:cancelled.signal,chatgptRequest:async()=>{count++;}});assert.equal(c.status,'cancelled');assert.equal(count,0);assert.equal(c.gate_status,'pending_human_review');
  console.log('Admission runner: isolated persisted history, nine bounded pinned requests, no search/tools/fallback, evolving context, withheld rubric, pending semantic grade, dry-run and cancellation passed (mocked provider).');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
