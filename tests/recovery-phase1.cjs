const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');
const {detectTaskProposalIntent,isFakeExecutionHallucination}=require('../desktop/conversation-core/durable-work.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
(async()=>{
 for(const text of ['Do not create a new folder','Can you explain how to download images from ChatGPT?'])assert.equal(detectTaskProposalIntent(text).isTaskProposal,false);
 assert.equal(detectTaskProposalIntent('Please archive the last ten Gmail newsletters').isTaskProposal,true);
 assert.equal(isFakeExecutionHallucination('I uploaded the video to your channel and published it successfully.'),true);
 const gate=require('../desktop/conversation-core/commercial-release-gate.cjs').evaluateCommercialReleaseGate({soakReport:{passed:true},supportBundleRedacted:true});assert.equal(gate.release_ready,false);
 const soak=require('../desktop/conversation-core/background-supervisor.cjs').runFaultInjectedSoakCheck();assert.equal(soak.passed,false);assert.equal(soak.fixture_checks_passed,true);
 let assertions=7;
 for(const modality of ['text','voice_note','voice_call']){
  for(const scenario of ['blocked','offline','old-backend']){
   const dir=fs.mkdtempSync(path.join(os.tmpdir(),'phase1-'));const calls=[];let modelCalls=0;
   try{
    const session=new TextSession({store:new ChatStore(dir,safe),getGeminiKey:()=>'test',fetchImpl:async()=>{modelCalls++;return {ok:true,json:async()=>({candidates:[{finishReason:'STOP',content:{parts:[{text:'{"action":"blocked"}'}]}}]})};},requestImpl:async(m,p,b)=>{calls.push(p);if(scenario==='offline')throw Error('offline');if(p==='/controller/start')return {id:'phase1-regression'};return {receipt_version:scenario==='old-backend'?undefined:'phase2-0.44.3',status:'blocked',requested_satisfied:false,executed:false,assistant_reply:scenario==='old-backend'?'I completed the download.':'No generation or download was performed.'};}});
    const r=await session.send({text:'Open ChatGPT and create an AI SEO image and save it to D drive',provider:'gemini',model:'gemini-test',webSearch:'off',archiveSearch:'off',modality});
    assert.equal(r.status,'replied');assert.equal(r.executed,false);assert.equal(calls.filter(x=>x==='/controller/start').length,1);assert(!calls.some(x=>x.includes('/tasks/')));assert.equal(modelCalls,0);assert(!r.reply.includes('completed the download'));assert.equal(r.modality,modality);assertions+=7;
   }finally{fs.rmSync(dir,{recursive:true,force:true});}
  }
 }
 // Ordinary text must not dispatch tools based on the model's invented claim.
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'phase1-text-'));try{
  const calls=[];const session=new TextSession({store:new ChatStore(dir,safe),getGeminiKey:()=>'test',requestImpl:async(m,p)=>{calls.push(p);return {};},fetchImpl:async()=>({ok:true,json:async()=>({candidates:[{finishReason:'STOP',content:{parts:[{text:'I uploaded the video to your channel and published it successfully.'}]}}]})})});
  const r=await session.send({text:'Hello',provider:'gemini',model:'gemini-test',webSearch:'off',archiveSearch:'off'});
  if(r.status!=='replied')console.error(r);assert.equal(r.status,'replied');assert(r.reply.includes('cannot verify'));assert(!calls.includes('/agent/unified-turn'));assertions+=3;
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 console.log(`Phase 1: ${assertions} Node assertions passed; isolated transport/model fixtures, not live browser qualification.`);
})().catch(e=>{console.error(e);process.exitCode=1;});
