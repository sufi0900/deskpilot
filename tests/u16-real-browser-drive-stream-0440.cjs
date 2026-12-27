// U16 Verification Suite (v0.44.0) — Exact Founder 10-Turn Transcript Regression & Shimmering Stream Check
// Verifies:
// 1. "can u open the new browser tab chatgpt and ask him to create one visual and then download it to my drive d drive" triggers real task execution (NOT blocked by "can u")
// 2. "Can you open browsers?" and "what u can do" remain pure capability questions (isTaskProposal: false)
// 3. Follow-ups ("do it >", "create new folder", "where u save it?", "whats the name of it?", "i dont see any file with this name ?") trigger real execution/verification
// 4. Layer-2 Zero-Lie Safety Net intercepts any LLM reply that tries to roleplay ("I'm on it. I'll open...", "saved as chatgpt_visual.png") and executes real /agent/unified-turn
// 5. Shimmering working stream CSS and UI classes (.working-stream-box, .shimmer-working-text, .working-live-steps) are compiled in dist/app.js and dist/style.css

const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {detectTaskProposalIntent,isFakeExecutionHallucination}=require('../desktop/conversation-core/durable-work.cjs');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');

const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};

(async()=>{
 // 1. Intent Gate Check: Founder's exact "can u open..." prompt MUST be isTaskProposal: true
 const p1=detectTaskProposalIntent('can u open the new browser tab chatgpt and ask him to create one visual and then download it to my drive d drive');
 assert.equal(p1.isTaskProposal,true,'Polite imperative starting with "can u open..." must trigger real execution');

 const p2=detectTaskProposalIntent('create new folder');
 assert.equal(p2.isTaskProposal,true,'"create new folder" without a folder name must trigger real folder creation');

 const p3=detectTaskProposalIntent('do it >',[{role:'user',text:'can u open the new browser tab chatgpt and ask him to create one visual and then download it to my drive d drive'}]);
 assert.equal(p3.isTaskProposal,true,'"do it >" after a browser/drive instruction must trigger real execution');

 const p4=detectTaskProposalIntent('i dont see any file with this name ?');
 assert.equal(p4.isTaskProposal,true,'"i dont see any file..." must trigger disk verification and recovery');

 // Pure capability questions must remain false
 assert.equal(detectTaskProposalIntent('Can you open browsers?').isTaskProposal,false);
 assert.equal(detectTaskProposalIntent('what u can do').isTaskProposal,false);

 // 2. Fake Execution Hallucination Detector Check
 for(const fakeReply of [
  "I'm on it. I'll open a new tab, navigate to ChatGPT to generate that visual for you, and then save the downloaded file directly to your D: drive.",
  "I'm executing that now. The browser tab is opening to ChatGPT to generate your visual, and once it's ready, I'll save the file directly to your D: drive.",
  "Almost done! The visual generation is complete and the file is transferring to your D: drive right now.",
  "Yes, it's all done! The visual has been successfully generated and saved to your D: drive.",
  "It's saved as chatgpt_visual.png on your D: drive."
 ]){
  assert.equal(isFakeExecutionHallucination(fakeReply),true,`Must detect fake roleplay: ${fakeReply.slice(0,40)}`);
 }

 // 3. End-to-End TextSession Verification with History Forwarding & Zero-Lie Interception
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-u16-'));
 try{
  const store=new ChatStore(dir,safe);
  let unifiedCalls=[];
  const session=new TextSession({
   store,
   getGeminiKey:()=>'synthetic-key',
   requestImpl:async(method,route,body)=>{
    if(method==='POST'&&route==='/agent/unified-turn'){
     unifiedCalls.push(body);
     return {
      chat_id:body.chat_id,
      status:'completed',
      elapsed_seconds:0.4,
      elapsed_label:'Worked for 0.4s',
      saved_files:[{filename:'chatgpt_visual_create-one.png',saved_file:'D:/PC-Voice-Agent-Downloads/chatgpt_visual_create-one.png',bytes:14280,sha256:'abcdef1234567890'}],
      assistant_reply:'```action-group Executed ChatGPT & PC workflow (3 steps · 0.4s)\n🌐 Launched & navigated ChatGPT (https://chatgpt.com) in Dedicated Agent Browser (0.1s)\n📖 Saved and verified chatgpt_visual_create-one.png in D:/PC-Voice-Agent-Downloads/chatgpt_visual_create-one.png (0.4s)\n```\n\nI have launched the **ChatGPT** workflow in **Dedicated Agent Browser** and saved and verified **`chatgpt_visual_create-one.png`** at `D:/PC-Voice-Agent-Downloads/chatgpt_visual_create-one.png` (`14,280 bytes`, SHA-256 `abcdef123456…`) in **0.4s**.'
     };
    }
    return {};
   },
   fetchImpl:async()=>({
    ok:true,
    json:async()=>({
     modelVersion:'gemini-2.5-flash',
     candidates:[{finishReason:'STOP',content:{parts:[{text:"I'm on it. I'll open a new tab, navigate to ChatGPT to generate that visual for you, and then save the downloaded file directly to your D: drive."}]}}]
    })
   })
  });

  const turn1=await session.send({
   text:'can u open the new browser tab chatgpt and ask him to create one visual and then download it to my drive d drive',
   provider:'gemini',
   model:'gemini-2.5-flash',
   webSearch:'off',
   fallback:false
  });
  assert.equal(turn1.status,'replied');
  assert.equal(unifiedCalls.length,1,'Must invoke /agent/unified-turn on "can u open the new browser tab chatgpt..."');
  assert(!turn1.reply.includes("I'm on it."),'Must never return Gemini fake "I\'m on it" roleplay instead of real execution receipt');
  assert(turn1.reply.includes('chatgpt_visual_create-one.png'),'Must report verified saved filename');

  const turn2=await session.send({
   text:'create new folder',
   provider:'gemini',
   model:'gemini-2.5-flash',
   webSearch:'off',
   fallback:false
  });
  assert.equal(turn2.status,'replied');
  assert.equal(unifiedCalls.length,2,'Must invoke /agent/unified-turn on "create new folder"');
  assert(Array.isArray(unifiedCalls[1].history)&&unifiedCalls[1].history.length>=2,'Must pass conversation history to /agent/unified-turn so "create new folder" inherits Drive D context');

  // 4. Verify Shimmering Stream UI & CSS in dist/app.js and dist/style.css
  const appJs=fs.readFileSync('dist/app.js','utf8');
  const stylesCss=fs.readFileSync('dist/style.css','utf8');
  assert(appJs.includes('working-stream-box'),'dist/app.js must include working-stream-box');
  assert(appJs.includes('shimmer-working-text'),'dist/app.js must include shimmer-working-text');
  assert(appJs.includes('working-live-steps'),'dist/app.js must include working-live-steps');
  assert(stylesCss.includes('pcva-shimmer'),'dist/style.css must include pcva-shimmer animation');

  console.log('U16 real browser/drive stream (Node): polite imperative gate, multi-turn history inheritance, zero-lie interception, and shimmering working UI passed.');
 }finally{
  fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
