const suiteWatchdog=setTimeout(()=>{console.error('Umbrella suite did not finish its asynchronous checks.');process.exitCode=1;},15000);
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');

const {
 classifyInputCategory,
 buildUnifiedUmbrellaInstructions,
 normalizeSessionHistoryMessages,
 formatRecentHistoryForSession,
 buildVoiceCallFollowupCue
}=require('../desktop/conversation-core/unified-umbrella.cjs');
const {ReasoningProvider}=require('../desktop/reasoning-provider.cjs');
const {toSpokenSummary}=require('../desktop/conversation-core/voice-delivery.cjs');

const tick=()=>new Promise(r=>setImmediate(r));

(async()=>{
 console.log('=== Unified Three-Input Umbrella, Direct Voice Call & Live Call Progress Survival Suite ===');

 // 1. Two-Category / Three-Input Classification & Shared Umbrella Policy
 assert.equal(classifyInputCategory('text'),'written_structured');
 assert.equal(classifyInputCategory('voice_note'),'written_structured');
 assert.equal(classifyInputCategory('voice_call'),'spoken_conversational');
 assert.equal(classifyInputCategory('text','voice_call'),'spoken_conversational');

 const textUmbrella=buildUnifiedUmbrellaInstructions({modality:'text'});
 const noteUmbrella=buildUnifiedUmbrellaInstructions({modality:'voice_note'});
 const callUmbrella=buildUnifiedUmbrellaInstructions({modality:'voice_call',responseMode:'voice_call'});

 assert.equal(textUmbrella.category,'written_structured');
 assert.equal(noteUmbrella.category,'written_structured');
 assert.equal(callUmbrella.category,'spoken_conversational');
 assert(textUmbrella.instructions.includes('Unified Three-Input Intelligence & Task Umbrella'));
 assert(noteUmbrella.instructions.includes('Category 1 Delivery Policy'));
 assert(callUmbrella.instructions.includes('Category 2 Delivery Policy'));

 // 2. Verify UI removes confusing 'Dictate long instruction' button from Voice Call
 const providerUiSource=fs.readFileSync(path.join(__dirname,'../ui/ProviderConversation.jsx'),'utf8');
 assert(!providerUiSource.includes('Dictate long instruction'),'Voice Call UI must not show a separate Dictate long instruction button');
 assert(providerUiSource.includes("defaultCaptureMode:'call'"),'Voice Call must use adaptive call capture mode');
 assert(providerUiSource.includes('progressFollowups:true'),'Voice Call must enable live spoken progress follow-ups');
 assert(providerUiSource.includes('Finish speaking now'),'Voice Call must provide clean Finish speaking now button while listening');

 const textUiSource=fs.readFileSync(path.join(__dirname,'../ui/TextConversation.jsx'),'utf8');
 assert(textUiSource.includes('useUnifiedCall'),'The single composer must use the shared call service');assert(!textUiSource.includes('/chats/sync-from-text'),'No separate conversation transfer');

 // 3. Verify LocalVoiceCapture 'call' mode handles both short questions and 30s-55s long instructions with natural pauses
 const captureSource=fs.readFileSync(path.join(__dirname,'../ui/local-voice-capture.js'),'utf8')
  .replace(/export class (\w+)/g,'globalThis.$1 = class $1')
  .replace('export async function checkLocalRecognition','globalThis.checkLocalRecognition = async function checkLocalRecognition');

 function createCaptureHarness(finalData='spoken call audio'){
  let now=0,amplitude=0;
  const intervals=new Set(),timeouts=new Set(),recorders=[];
  const track={stopped:false,stop(){this.stopped=true;}};
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
  const ctx={
   Blob,Uint8Array,Float32Array,console,
   performance:{now:()=>now},
   setInterval:f=>(intervals.add(f),f),
   clearInterval:f=>intervals.delete(f),
   setTimeout:f=>(timeouts.add(f),f),
   clearTimeout:f=>timeouts.delete(f),
   navigator:{mediaDevices:{getUserMedia:async()=>stream}},
   AudioContext:class{
    async resume(){}
    async close(){this.closed=true;}
    createAnalyser(){return {fftSize:1024,getFloatTimeDomainData:a=>a.fill(amplitude)};}
    createMediaStreamSource(){return {connect(){}};}
   },
   MediaRecorder:class{
    static isTypeSupported(t){return t.startsWith('audio/webm');}
    constructor(){this.state='inactive';recorders.push(this);}
    start(){this.state='recording';}
    pause(){this.state='paused';}
    resume(){this.state='recording';}
    stop(){this.state='inactive';this.ondataavailable?.({data:new Blob([finalData])});this.onstop?.();}
   }
  };
  vm.createContext(ctx);
  vm.runInContext(captureSource,ctx);
  return {
   ctx,track,recorders,
   step(ms,val=0){
    amplitude=val;
    for(let t=0;t<ms;t+=50){
     now+=50;
     for(const fn of [...intervals])fn();
    }
   }
  };
 }

 // 3a. Long 28-second instruction in 'call' mode with a 1.5-second thinking pause in the middle does NOT cut off early!
 const callH=createCaptureHarness('detailed call instruction audio');
 const callMic=new callH.ctx.LocalVoiceCapture({mode:'call'});
 const callPending=callMic.start();
 await tick();
 callH.step(12000,0.1); // 12 seconds of continuous speech
 callH.step(1500,0);    // 1.5s natural thinking pause -> must stay recording!
 assert.equal(callH.recorders[0].state,'recording','Call mode must tolerate natural 1.5s thinking pauses during long instructions');
 callH.step(15000,0.1); // 15 more seconds of detailed instruction (28.5s total, well past old 15s limit!)
 assert.equal(callH.recorders[0].state,'recording','Call mode must not cut off at 15 seconds');
 callH.step(2300,0);assert.equal(callH.recorders[0].state,'recording','A 2.3 second pause must not submit');
 callH.step(2800,0);    // Five seconds of silence completes capture.
 const callRecorded=await callPending;
 assert.equal(callRecorded.status,'recorded');
 assert.equal(callRecorded.endpoint,'speech_end');
 assert(callH.track.stopped);

 // 3b. Capture returns cap metadata; LiveSession separately blocks submission of partial instructions.
 const capCallH=createCaptureHarness('55s call audio');
 const capCallMic=new capCallH.ctx.LocalVoiceCapture({mode:'call'});
 const capCallPending=capCallMic.start();
 await tick();
 capCallH.step(55050,0.1);
 const capCallRes=await capCallPending;
 assert.equal(capCallRes.status,'recorded','Reaching 55s returns recorded audio with explicit cap metadata');
 assert.equal(capCallRes.capture_limit_reached,true);

 // 4. Mid-Conversation Continuity: Text Chat + Voice Note -> Live Voice Call + Backend Progress Tracking
 const tmpRoot=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-umbrella-'));
 try{
  const priorConversation=[
   {role:'user',text:'We are building Project Atlas with a budget of PKR 45,000 and deadline Friday.'},
   {role:'assistant',text:'Got it. Project Atlas is set with a PKR 45,000 budget and a Friday deadline.'},
   {role:'user',text:'Actually, via voice note: update the Project Atlas deadline to Monday and add a browser research step.'},
   {role:'assistant',text:'Updated Project Atlas: deadline is now Monday, with the browser research step added.'}
  ];
  const capturedPrompts=[];
  let toolDispatched=0;
  let progressDuringTool=null;
  let rp;
  rp=new ReasoningProvider({
   root:tmpRoot,
   safeStorage:{isEncryptionAvailable:()=>false},
   request:async(method,route,body)=>{
    if(route==='/live/start')return {id:'sess12345678901234567890',chat_id:'chat-atlas',observations:{}};
    if(route.endsWith('/input'))return {};
    if(route.endsWith('/tool')){
     toolDispatched++;
     progressDuringTool=rp.progress('sess12345678901234567890');
     return {status:'completed',verified:true,message:'Created folder Project-Atlas and saved summary.txt.'};
    }
    if(route.endsWith('/end'))return {ended:true};
    return {};
   },
   fetchImpl:async()=>{throw new Error('No external network in unit test');}
  });

  const started=await rp.start({
   provider:'ollama',
   model:'qwen3:8b',
   history:priorConversation
  });
  assert.equal(started.seeded_messages,4,'Voice call session must seed all 4 prior Text/Voice Note messages');

  let roundCount=0;
  rp.completion=async(c,messages)=>{
   roundCount++;
   capturedPrompts.push(structuredClone(messages));
   if(roundCount===1){
    return {
     content:'',
     tool_calls:[{id:'call_1',type:'function',function:{name:'discover_tools',arguments:JSON.stringify({names:['workspace_state']})}}]
    };
   }
   if(roundCount===2){
    const firstFileTool=[...c.enabledTools][0]||'create_folder';
    return {
     content:'',
     tool_calls:[{id:'call_2',type:'function',function:{name:firstFileTool,arguments:JSON.stringify({path:'Project-Atlas'})}}]
    };
   }
   return {
    content:'I have created the Project Atlas folder for your Monday deadline and PKR 45,000 budget.'
   };
  };

  const callTurnResult=await rp.turn('sess12345678901234567890',{
   text:'Now please run the folder setup for our project and tell me what deadline and budget you used.',
   response_mode:'voice_call',
   modality:'voice_call',
   webSearch:'off'
  });

  assert.equal(callTurnResult.modality,'voice_call');
  assert.equal(callTurnResult.input_category,'spoken_conversational');
  assert(callTurnResult.spoken_reply.includes('Project-Atlas')||callTurnResult.spoken_reply.includes('Project Atlas'));
  assert(toolDispatched===1,'Multi-step tool call must execute during voice call turn');
  assert(progressDuringTool&&progressDuringTool.stage==='Running requested tools','Progress endpoint must report active tool execution stage');
  assert(progressDuringTool.cue.includes('tool step'),'Progress endpoint must provide a human-friendly spoken follow-up cue');

  // Verify the system + conversation messages sent to the model contained the seeded prior Text/Voice Note history!
  const sentMessages=capturedPrompts[0];
  assert(sentMessages.some(m=>m.role==='user'&&m.content.includes('Project Atlas')),'Seeded history from Text Chat / Voice Note must be present in Voice Call prompt');
  assert(sentMessages.some(m=>m.role==='user'&&m.content.includes('deadline to Monday')),'Voice Note correction must be present in Voice Call prompt');
  assert(sentMessages[0].content.includes('This turn is an active voice call'),'Voice Call system prompt must include spoken paragraph instruction');
  assert(sentMessages[0].content.includes('Unified Three-Input Intelligence & Task Umbrella'),'System prompt must include Unified Three-Input Umbrella instructions');

  // 5. Verify LiveSession Spoken Acknowledgment & Periodic Progress Follow-ups during a long Voice Call turn
  const liveSessionSource=fs.readFileSync(path.join(__dirname,'../ui/live-session.js'),'utf8')
   .replace('export class LiveSession','globalThis.LiveSession = class LiveSession');
  const spokenUtterances=[],progressEvents=[],states=[];
  const realSetTimeout=setTimeout,realClearTimeout=clearTimeout;
  const vmCtx={
   Blob,Uint8Array,performance,
   setTimeout:realSetTimeout,
   clearTimeout:realClearTimeout,
   clearInterval
  };
  vm.createContext(vmCtx);
  vm.runInContext(liveSessionSource,vmCtx);

  const live=new vmCtx.LiveSession({
   model:'qwen3:8b',
   defaultCaptureMode:'call',
   progressFollowups:true,
   ackDelayMs:30,
   progressPollMs:45,
   spokenFollowupCooldownMs:50,
   onProgressFollowup:e=>progressEvents.push(e),
   onState:s=>states.push(s),
   onLevel(){},
   onMessage(){},
   onTask(){},
   onError:e=>{throw new Error('Unexpected LiveSession error: '+e);},
   speechOutput:{
    prepareText:t=>t,
    play:async t=>{spokenUtterances.push(t);return {first_audio_ms:10};},
    cancel(){}
   },
   call:async(m,p,b)=>{
    if(p==='/voice')return {text:'Please research and organize my Project Atlas files and tell me when done.'};
    if(p==='/conversations/live-1/progress'){
     return {
      stage:'Running requested tools',
      details:'Step 1: organizing Project Atlas files',
      cue:"I'm working on the next step: organizing Project Atlas files."
     };
    }
    if(p==='/conversations/live-1/turn'){
     await new Promise(r=>setTimeout(r,140));
     return {
      reply:'### Project Atlas Complete\n\n- Organized files in `D:\\Project-Atlas`.\n- Confirmed Monday deadline.',
      spoken_reply:toSpokenSummary('### Project Atlas Complete\n\n- Organized files in `D:\\Project-Atlas`.\n- Confirmed Monday deadline.')
     };
    }
    if(p==='/metrics')return {};
    return {};
   }
  });
  live.id='live-1';
  const audioBlob=new Blob(['fake spoken audio']);
  await live.process(audioBlob,audioBlob.size);
  clearTimeout(live.resumeTimer);

  assert(progressEvents.some(e=>e.initial===true),'LiveSession must emit initial spoken acknowledgment on a long turn');
  assert(progressEvents.some(e=>e.stage==='Running requested tools'),'LiveSession must emit stage progress follow-up during tool execution');
  assert(spokenUtterances.length>=2,'LiveSession must speak both progress follow-up cue(s) and final completion answer');
  assert(spokenUtterances.at(-1).includes('Project Atlas Complete'),'Final spoken utterance must be the completed vocal-friendly answer');
  assert(!spokenUtterances.at(-1).includes('###'),'Final spoken utterance must not contain raw markdown heading hashes');

  console.log('Synthetic umbrella/capture/history/progress checks passed; live semantic, archive parity and load acceptance remain pending.');
 }finally{
  fs.rmSync(tmpRoot,{recursive:true,force:true});
 }
})().catch(e=>{
 console.error(e);
 process.exitCode=1;
}).finally(()=>clearTimeout(suiteWatchdog));
