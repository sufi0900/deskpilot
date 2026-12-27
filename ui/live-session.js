function selectSpokenPreCue(text='',epoch=0){
 const choices=["Okay, let me work through that.","Let me put that together for you.","I'll take a moment to think that through."];
 const hash=String(text).split('').reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,epoch);return choices[hash%choices.length];
}

export class LiveSession {
 static selectSpokenPreCue=selectSpokenPreCue;
 constructor({call,onState,onLevel,onMessage,onTask,onError,onTiming=()=>{},device,model,speechOutput=null,reviewTranscript=null,captureFactory=null,reviewLongTranscript=null,onInput=()=>{},onReplyProgress=()=>{},defaultCaptureMode='short',progressFollowups=false,ackDelayMs=2500,progressPollMs=3500,spokenFollowupCooldownMs=12000,onProgressFollowup=()=>{},transcriptPreview=null,unlimitedCall=false,automaticTranscript=false}){Object.assign(this,{call,onState,onLevel,onMessage,onTask,onError,onTiming,device,model,speechOutput,reviewTranscript,captureFactory,reviewLongTranscript,onInput,onReplyProgress,defaultCaptureMode,progressFollowups,ackDelayMs,progressPollMs,spokenFollowupCooldownMs,onProgressFollowup,transcriptPreview,unlimitedCall,automaticTranscript});this.closed=false;this.epoch=0;this.timer=null;this.resumeTimer=null;this.progressTimer=null;this.ackTimer=null;}
 async start(){
  try{
   this.onState('Connecting');if(this.captureFactory){const session=await this.call('POST','/conversations',{text:'Start live conversation',model:this.model});this.id=session.id;if(this.closed){await this.call('POST',`/conversations/${this.id}/end`).catch(()=>{});return;}this.listen();return;}this.stream=await navigator.mediaDevices.getUserMedia({audio:{deviceId:this.device?{exact:this.device}:undefined,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
   if(this.closed){this.stream.getTracks().forEach(t=>t.stop());return;}
   for(const track of this.stream.getAudioTracks?.()||[])track.onended=()=>{if(!this.closed){this.onError('Microphone disconnected. Reconnect it and start voice again; no instruction was replayed.');this.end();}};
   this.audio=new AudioContext();await this.audio.resume();this.analyser=this.audio.createAnalyser();this.analyser.fftSize=1024;this.audio.createMediaStreamSource(this.stream).connect(this.analyser);
   const s=await this.call('POST','/conversations',{text:'Start live conversation',model:this.model});this.id=s.id;
   if(this.closed){await this.call('POST',`/conversations/${this.id}/end`).catch(()=>{});return;}
   this.listen();
  }catch(e){this.onError(e.message);await this.end();}
 }
 startLongInstruction(){
  if(this.closed||!this.captureFactory||!this.reviewLongTranscript||this.processing||!['Listening','Getting ready','Getting microphone ready','Paused after error'].includes(this.state))return false;
  clearTimeout(this.resumeTimer);const previous=this.capture;this.capture=null;previous?.cancel();this.listenLocal('long');return true;
 }
 finishLongInstruction(){if(this.captureMode==='long'&&this.capture){this.state='Finishing long instruction';this.onState(this.state);this.capture.finishRecording();}}
 cancelLongInstruction(){if(this.captureMode!=='long'||!this.capture)return;const capture=this.capture;this.capture=null;this.captureMode=null;capture.cancel();this.scheduleListen();}
 finishCurrentUtterance(){
  if(this.closed||this.processing)return false;
  if(this.capture&&typeof this.capture.finishRecording==='function'){
   this.state='Finishing spoken turn';this.onState(this.state);
   return this.capture.finishRecording();
  }
  if(this.recorder?.state==='recording'){
   this.state='Finishing spoken turn';this.onState(this.state);
   this.recorder.stop();
   return true;
  }
  return false;
 }
 async handleInputLimit(){
  if(this.closed)return;this.timings={};this.turnStarted=performance.now();
  const message='That instruction reached the recording limit. Nothing was submitted. Please give a complete shorter instruction, or use a voice note.';
  this.onInput({status:'blocked_recording_limit',submitted:false});await this.speak(message);if(this.closed)return;this.onError(message);this.state='Paused after error';this.onState(this.state);
 }
 async listenLocal(mode=this.defaultCaptureMode||'short'){
  if(this.closed||this.capture||this.processing)return;clearTimeout(this.resumeTimer);this.captureMode=mode;this.state=mode==='long'?'Dictating long instruction':'Getting microphone ready';this.onState(this.state);
  const captureGeneration=this.captureGeneration=(this.captureGeneration||0)+1;
  const current=()=>!this.closed&&captureGeneration===this.captureGeneration;
  this.transcriptPreview?.begin();
  const capture=this.capture=this.captureFactory({mode,unlimited:Boolean(this.unlimitedCall&&mode==='call'),onState:label=>{if(this.closed||this.capture!==capture)return;if(label==='Finishing recording')this.transcriptPreview?.finish();this.state=label.startsWith('Listening')?'Listening':label;this.onState(this.state);},...(this.transcriptPreview?.push?{onPCM:(pcm,speech)=>this.transcriptPreview.push(pcm,speech),onPreviewUnavailable:()=>this.transcriptPreview.unavailable()}:{} )});
  try{const result=await capture.start(this.device);if(this.closed||this.capture!==capture)return;this.finalizingCapture=capture;this.capture=null;this.captureMode=null;
   if(result.status==='recorded'&&mode==='call'&&result.capture_limit_reached&&!this.unlimitedCall){this.transcriptPreview?.cancel();await this.handleInputLimit();return;}
   if(result.status==='recorded'){this.state='Transcribing';this.onState(this.state);try{await this.transcriptPreview?.finish();}catch{this.onError('Captions unavailable; continuing with recorded audio.');}if(!current())return;await this.process(result.blob,result.bytes,{transcription:result.transcription,long:mode==='long',capture_limit_reached:!!result.capture_limit_reached});}
   else if(result.status==='no_speech'){this.transcriptPreview?.cancel();this.scheduleListen();}
   else if(result.status!=='cancelled'){this.onError(result.message||'Microphone capture failed.');this.state='Paused after error';this.onState(this.state);}
  }catch(e){if(current()){this.onError(e.message);this.state='Paused after error';this.onState(this.state);}}
  finally{capture.turnTranscriber?.cancel();if(this.finalizingCapture===capture)this.finalizingCapture=null;capture.cancel();if(this.capture===capture)this.capture=null;}
 }
 listen(){
  if(this.captureFactory){this.listenLocal();return;}
  if(this.closed)return;clearTimeout(this.resumeTimer);this.stream.getTracks().forEach(t=>t.enabled=true);this.onState('Listening');this.state='Listening';
  const r=new MediaRecorder(this.stream),chunks=[];this.recorder=r;this.legacyInputLimit=false;let size=0,started=performance.now(),speechStart=0,lastSpeech=0,hadSpeech=false;let samples=new Float32Array(this.analyser.fftSize);
  r.ondataavailable=e=>{if(e.data.size){chunks.push(e.data);size+=e.data.size;}};
  r.onstop=()=>{clearInterval(this.timer);this.timer=null;this.stream?.getTracks().forEach(t=>t.enabled=false);this.onLevel(0);if(this.closed)return;if(!hadSpeech){this.listen();return;}if(this.legacyInputLimit){this.handleInputLimit();return;}this.process(new Blob(chunks),size);};
  r.onerror=e=>{this.onError(e.error?.message||'Microphone recording failed.');this.end();};r.start(250);
  this.timer=setInterval(()=>{this.analyser.getFloatTimeDomainData(samples);const rms=Math.sqrt(samples.reduce((a,x)=>a+x*x,0)/samples.length);this.onLevel(Math.min(1,rms*8));const now=performance.now();if(rms>.018){if(!speechStart)speechStart=now;lastSpeech=now;if(now-speechStart>=250)hadSpeech=true;}else if(!hadSpeech&&now-lastSpeech>200)speechStart=0;
   if(size>8*1024*1024){this.onError('Recording too large. Session ended.');this.end();return;}
   const pauseWindow=this.defaultCaptureMode==='call'?5000:1200;
   if((hadSpeech&&now-lastSpeech>pauseWindow)||(!this.unlimitedCall&&now-started>55000)){this.legacyInputLimit=!this.unlimitedCall&&now-started>55000;if(r.state==='recording')r.stop();}
  },50);
 }
 startCallProgressMonitor(generation,text=''){
  if(!this.progressFollowups)return ()=>{};
  let active=true,progressSpeaking=false,lastCueAt=0,lastStageKey='',cuePromise=null;
  const isAlive=()=>active&&!this.closed&&generation===this.epoch;
  const speakCue=async(cue,meta={})=>{
   if(!isAlive()||!cue||progressSpeaking)return;
   progressSpeaking=true;
   lastCueAt=Date.now();
   this.onProgressFollowup({cue,...meta});
   try{
    if(this.speechOutput?.play){
     cuePromise=Promise.resolve(this.speechOutput.play(cue,{}));await cuePromise;
    }
   }catch{}finally{
    progressSpeaking=false;
   }
  };
  this.ackTimer=setTimeout(()=>{
   if(!isAlive())return;
   if(text.trim().split(/\s+/).length<5&&!/\b(explain|teach|compare|plan|search|research|analy[sz]e)\b/i.test(text))return;
   const ackCue=LiveSession.selectSpokenPreCue(text,generation);
   this.state='Working on your request…';
   this.onState(this.state);
   speakCue(ackCue,{stage:'Acknowledged',initial:true});
  },this.ackDelayMs);
  const poll=async()=>{
   if(!isAlive())return;
   try{
    const p=await this.call('GET',`/conversations/${this.id}/progress`);
    if(!isAlive()||!p||typeof p!=='object')return;
    if(['Thinking','Searching the web','Running requested tools','Preparing the researched answer','Preparing the answer'].includes(p.stage)){
     const label=p.details?`${p.stage} (${p.details})`:p.stage;
     this.state=label;
     this.onState(this.state);
     const stageKey=`${p.stage}:${p.details||''}`;
     const now=Date.now();
     if(stageKey!==lastStageKey&&now-lastCueAt>=this.spokenFollowupCooldownMs){
      lastStageKey=stageKey;
      const cue=p.stage==='Searching the web'?'The search stage is in progress. I do not have a verified answer yet.':p.stage==='Running requested tools'?'A tool step is being processed. I will report its result when available.':p.stage.startsWith('Preparing')?'Putting your answer together now.':'Still working on your request.';
      await speakCue(cue,{stage:p.stage,details:p.details||'',initial:false});
     }
    }
   }catch{}
   if(isAlive()){
    this.progressTimer=setTimeout(poll,this.progressPollMs);
   }
  };
  this.progressTimer=setTimeout(poll,this.progressPollMs);
  return async()=>{
   active=false;
   clearTimeout(this.ackTimer);this.ackTimer=null;
   clearTimeout(this.progressTimer);this.progressTimer=null;
   if(progressSpeaking&&cuePromise&&!this.closed){
    let drain;try{await Promise.race([cuePromise.catch(()=>{}),new Promise(resolve=>{drain=setTimeout(resolve,1000);})]);}finally{clearTimeout(drain);}
   }
   if(progressSpeaking)this.speechOutput?.cancel?.();
  };
 }
 async process(blob,size,options={}){if(this.closed||this.processing)return;this.processing=true;const generation=++this.epoch;const input={recording_id:generation,revision:0,status:'recognizing'};this.onInput({...input});try{
  this.timings={};this.turnStarted=performance.now();this.state='Transcribing';this.onState(this.state);if(size>8*1024*1024)throw Error('Recording too large.');
  const bytes=Array.from(new Uint8Array(await blob.arrayBuffer()));if(this.closed||generation!==this.epoch)return;
  const chunked=await options.transcription;const transcript={...(chunked||await this.call('POST','/voice',bytes))};if(this.closed||generation!==this.epoch)return;
  this.timings.transcription=(performance.now()-this.turnStarted)/1000;this.onTiming({...this.timings});let thinkingStarted;let text=transcript.text?.trim();
  if(this.automaticTranscript)transcript.needs_review=false;
  // Conversational calls may use retained low-confidence words without a modal.
  // Empty/repetitive/fragmentary/limited captures get a spoken retry, never a guessed command.
  if(this.automaticTranscript&&transcript.needs_repeat&&!options.capture_limit_reached){
   const candidate=transcript.candidate_text?.trim();
   const severe=transcript.recognition?.requires_retry??/repetiti|fragment|no clear|background|breath|quarantin/i.test(transcript.reason||'');
   if(candidate&&!severe){text=candidate;transcript.needs_repeat=false;}
  }
  if(this.automaticTranscript&&(transcript.needs_repeat||options.capture_limit_reached||!text)){
   input.status='needs_repeat';this.onInput({...input});this.transcriptPreview?.cancel();
   await this.speak(options.capture_limit_reached?'That recording reached its limit. Please split your instruction into shorter turns.':"I couldn't catch that clearly. Could you repeat it?");
   if(!this.closed&&generation===this.epoch)this.scheduleListen();return;
  }
  if(transcript.needs_repeat||transcript.needs_review||(options.capture_limit_reached&&!options.long)){
   const raw=transcript.needs_review?text:transcript.candidate_text??transcript.raw_text??text??'';this.transcriptPreview?.rejected(raw,transcript.reason);if(this.captureFactory)this.onError(transcript.reason||'Recording limit reached. Review before sending.');
   if(this.reviewTranscript){this.state='Review recognized instruction';this.onState(this.state);text=await this.reviewTranscript(raw,{uncertain:true,reason:transcript.reason,rawText:transcript.raw_text&&transcript.raw_text!==raw?transcript.raw_text:undefined,segments:transcript.segments,audio:blob,capture_limit_reached:!!options.capture_limit_reached});if(this.closed||generation!==this.epoch)return;if(!text){this.scheduleListen();return;}options.alreadyReviewed=true;}
   else {input.status='needs_repeat';this.onInput({...input});if(!this.captureFactory){this.onMessage('assistant',transcript.reason||'Please repeat your instruction.');await this.speak(transcript.reason||'Please repeat your instruction.');if(!this.closed)this.scheduleListen();}else{this.state='Paused after error';this.onState(this.state);}return;}
  }if(!text){input.status='empty';this.onInput({...input});this.scheduleListen();return;}const recognized=text;
  const review=options.long?this.reviewLongTranscript:this.automaticTranscript?null:this.reviewTranscript;if(options.long&&!review)throw Error('Long instruction review is unavailable. Nothing was submitted.');
  if(review&&!options.alreadyReviewed){input.status='review';this.onInput({...input});this.state='Review recognized instruction';this.onState(this.state);text=await review(text,{capture_limit_reached:!!options.capture_limit_reached,long:!!options.long});if(this.closed||generation!==this.epoch)return;if(!text){input.status='discarded';this.onInput({...input});this.scheduleListen();return;}}
  if(typeof text!=='string'||!text.trim()||text.length>16000)throw Error('Recognized instruction is invalid. Please record it again.');text=text.trim();input.revision=text===recognized?0:1;input.status='submitted';this.onInput({...input});
  this.transcriptPreview?.submitted(text);thinkingStarted=performance.now();this.onMessage('user',text);this.onState('Thinking');this.state='Thinking';
  const stopMonitor=this.startCallProgressMonitor(generation,text);
  let answer;
  try{
   answer=await this.call('POST',`/conversations/${this.id}/turn`,{text,response_mode:'voice_call'});
  }finally{
   await stopMonitor();
  }
  if(this.closed||generation!==this.epoch)return;
  if(answer?.status==='listening'){this.scheduleListen();return;}
  this.timings.thinking=(performance.now()-thinkingStarted)/1000;this.onTiming({...this.timings});const voiceKey=this.id+':'+generation;const rawSpoken=typeof answer.spoken_reply==='string'&&answer.spoken_reply.trim()?answer.spoken_reply:answer.reply;const callText=this.speechOutput?.prepareText?.(rawSpoken);this.onReplyProgress({key:voiceKey,replyText:answer.reply,text:callText||rawSpoken,characters:0,phase:'preparing'});this.onMessage('assistant',answer.reply,{voiceKey,...(callText?{callText}:{})});if(answer.route_notice)this.onError(answer.route_notice);if(answer.task)this.onTask(answer.task);
  try{await this.speak(typeof answer.spoken_reply==='string'&&answer.spoken_reply.trim()?answer.spoken_reply:answer.reply,p=>this.onReplyProgress({...p,key:voiceKey}));}finally{this.onReplyProgress({key:voiceKey,phase:'finished'});}if(!this.closed&&generation===this.epoch)await this.call('POST','/metrics',Object.fromEntries(['transcription','thinking','speech','voiceStart','toAudio'].filter(k=>Number.isFinite(this.timings[k])&&this.timings[k]>=0&&this.timings[k]<=3600).map(k=>[k,this.timings[k]]))).catch(e=>this.onError('Reply completed, but timings could not be saved: '+e.message));if(this.closed||generation!==this.epoch)return;
  this.scheduleListen();
 }catch(e){if(!this.closed&&generation===this.epoch){this.onError(e.message);this.state='Paused after error';this.onState(this.state);}}finally{this.processing=false;if(this.closed&&input.status!=='submitted'){input.status='cancelled';this.onInput({...input});}}
 }
 async speak(text,onProgress=()=>{}){
  this.state='Speaking';this.onState(this.state);const speechStarted=performance.now();
  if(this.speechOutput){try{const delivery=await this.speechOutput.play(text,{onProgress});if(Number.isFinite(delivery?.first_audio_ms)){this.timings.voiceStart=delivery.first_audio_ms/1000;this.timings.toAudio=(speechStarted-this.turnStarted)/1000+delivery.first_audio_ms/1000;}}catch(e){if(!this.closed)this.onError(e.message);}this.timings={...this.timings,speech:(performance.now()-speechStarted)/1000};this.onTiming({...this.timings});return;}
  const localVoices=()=>globalThis.speechSynthesis?.getVoices().filter(v=>v.localService&&v.lang.toLowerCase().startsWith('en'))||[];
  if(globalThis.speechSynthesis&&!localVoices().length){
   await new Promise(resolve=>{let timer;const finish=()=>{clearTimeout(timer);speechSynthesis.removeEventListener('voiceschanged',changed);this.cancelVoiceWait=null;resolve();};const changed=()=>{if(localVoices().length)finish();};this.cancelVoiceWait=finish;speechSynthesis.addEventListener('voiceschanged',changed);timer=setTimeout(finish,2000);changed();});
  }
  if(this.closed)return;return new Promise(resolve=>{
   this.finishSpeech=resolve;
   if(!globalThis.speechSynthesis){this.onError('Speech playback unavailable; reply is shown as text.');resolve();return;}
   const voices=localVoices();
   if(!voices.length){this.onError('No local English Windows voice available. Read the reply, or install an English speech voice in Windows.');resolve();return;}
   const utterance=new SpeechSynthesisUtterance(text);utterance.voice=voices[0];utterance.lang=voices[0].lang;utterance.onstart=()=>{this.timings={...this.timings,voiceStart:(performance.now()-speechStarted)/1000,toAudio:this.turnStarted===undefined?undefined:(performance.now()-this.turnStarted)/1000};this.onTiming({...this.timings});this.onError('');};utterance.onend=()=>resolve();utterance.onerror=e=>{this.onError('Speech playback failed: '+(e.error||'unknown error')+'. Reply is available as text.');resolve();};speechSynthesis.speak(utterance);
  });
 }
 scheduleListen(){if(!this.closed){this.state='Getting ready';this.onState(this.state);this.resumeTimer=setTimeout(()=>this.listen(),700);}}
 resume(){if(this.closed||!['Speaking','Waiting for plan review','Paused after error'].includes(this.state))return;if(this.state==='Speaking'){this.speechOutput?.cancel();globalThis.speechSynthesis?.cancel();this.finishSpeech?.();}else this.scheduleListen();}
 async end(){
  if(this.closed)return;this.closed=true;this.captureGeneration=(this.captureGeneration||0)+1;this.epoch++;this.transcriptPreview?.cancel();this.cancelReview?.();this.finalizingCapture?.turnTranscriber?.cancel();this.capture?.cancel();this.capture=null;clearInterval(this.timer);clearTimeout(this.resumeTimer);clearTimeout(this.ackTimer);clearTimeout(this.progressTimer);this.cancelVoiceWait?.();this.speechOutput?.cancel();globalThis.speechSynthesis?.cancel();this.finishSpeech?.();
  if(this.recorder?.state==='recording')this.recorder.stop();this.stream?.getTracks().forEach(t=>t.stop());if(this.audio)this.audio.close().catch(()=>{});this.onLevel(0);this.onState('Ending session');
  if(this.id)await this.call('POST',`/conversations/${this.id}/end`).catch(e=>this.onError('Local session stopped; backend end failed: '+e.message));
  this.onState('Session ended');
 }
}
