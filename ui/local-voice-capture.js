// Energy-based endpointing is a capture heuristic, never recognition or authorization.
export class SpeechEndpoint {
 constructor(started,{threshold=.018,minSpeechMs=250,silenceMs=1200,idleMs=8000,maxMs=15000,manual=false,callMode=false,unlimited=false,preferNeural=false}={}){
  Object.assign(this,{started,threshold:callMode&&threshold===.018?.0015:threshold,minSpeechMs:callMode&&minSpeechMs===250?180:minSpeechMs,silenceMs,idleMs,maxMs:unlimited?1200000:maxMs,manual,callMode,unlimited,preferNeural});
  this.first=null;this.last=null;this.hadSpeech=false;this.noiseFloor=.0003;this.neural=null;this.neuralHadSpeech=false;this.previousRms=0;this.quietRms=.0003;this.onsetAt=null;this.onsetUntil=0;
 }
 observeActivity(result){
  if(!result||!Number.isFinite(result.endAt)||!Number.isFinite(result.observedAt))return;
  this.neural=result;this.preferNeural=true;
  if(result.speech||(this.onsetAt!==null&&(result.windowEndAt??result.observedAt)>=this.onsetAt)){this.onsetAt=null;this.onsetUntil=0;}
  if(result.speech){this.neuralHadSpeech=true;this.hadSpeech=true;this.first??=result.endAt;this.last=Math.max(this.last??this.started,result.endAt);}
 }
 sample(rms,now){
  if(!Number.isFinite(rms)||!Number.isFinite(now))return null;
  const neuralFresh=this.neural&&now-this.neural.observedAt<=2500;
  if(neuralFresh&&!this.neural.speech){
   if(this.hadSpeech&&rms>Math.max(this.threshold,this.quietRms*2.8)&&rms>this.previousRms*1.8){this.onsetAt=now;this.onsetUntil=now+2500;}
   if(this.onsetAt===null)this.quietRms=.95*this.quietRms+.05*Math.max(.00005,rms);
  }
  this.previousRms=rms;
  this.isSpeaking=neuralFresh?this.neural.speech||now<this.onsetUntil:rms>Math.max(this.threshold,this.callMode?this.noiseFloor*2.8:0);
  if(!neuralFresh){
   const threshold=this.callMode?Math.max(this.threshold,this.noiseFloor*2.8):this.threshold;
   if((!this.preferNeural||now-this.started>2500)&&rms>threshold){if(this.first===null)this.first=now;this.last=now;if(now-this.first>=this.minSpeechMs)this.hadSpeech=true;}
   else {if(this.callMode&&rms<=threshold)this.noiseFloor=.97*this.noiseFloor+.03*Math.max(.00005,rms);if(!this.hadSpeech&&this.last!==null&&now-this.last>200)this.first=null;}
  }
  if(!this.manual&&this.hadSpeech&&this.last!==null&&now-this.last>=this.silenceMs&&now>=this.onsetUntil)return 'speech_end';
  if(now-this.started>=this.maxMs)return (this.manual||(this.callMode&&this.hadSpeech))?'time_limit':this.callMode?'no_speech':'too_long';
  if(!this.manual&&!this.hadSpeech&&(this.first===null||this.last===null||now-this.last>200)&&now-this.started>=this.idleMs)return 'no_speech';
  return null;
 }
}

// Acoustic endpoint only: it never discards interior audio or asks ASR to guess
// whether a user is finished. Stationary post-speech room air/hiss does not reset the quiet clock.
export class QuietTurnEndpoint {
 constructor(started,{silenceMs=3500,maxMs=1200000,manual=false,idleMs=15000}={}){Object.assign(this,{started,silenceMs,maxMs,manual,idleMs});this.history=[];this.recent=[];this.votes=[];this.noiseFloor=.0002;this.last=null;this.first=null;this.hadSpeech=false;this.isSpeaking=false;}
 observeActivity(result){this.neural=result;}
 sample(rms,now){
  if(!Number.isFinite(rms)||!Number.isFinite(now))return null;
  this.recent.push(Math.max(.00001,rms));if(this.recent.length>24)this.recent.shift();
  const sorted=[...this.recent].sort((a,b)=>a-b),floor=sorted[Math.floor(sorted.length*.2)];
  this.noiseFloor=Math.max(.00002,floor);
  const variation=sorted[Math.floor(sorted.length*.9)]/this.noiseFloor;
  // A rolling 1.2s room baseline replaces the stale 30s percentile. An isolated
  // energy spike cannot keep the clock alive; require sustained envelope votes.
  const candidate=rms>Math.max(.00025,this.noiseFloor*1.5)&&variation>1.8;
  this.votes.push(candidate);if(this.votes.length>5)this.votes.shift();
  this.isSpeaking=candidate&&this.votes.filter(Boolean).length>=3;
  if(this.isSpeaking){this.first??=now;this.last=now;this.hadSpeech=true;}
  this.quietMs=this.last===null?now-this.started:now-this.last;
  if(!this.manual&&this.hadSpeech&&this.quietMs>=this.silenceMs)return 'speech_end';
  if(now-this.started>=this.maxMs)return this.hadSpeech||this.manual?'time_limit':'no_speech';
  if(!this.manual&&!this.hadSpeech&&now-this.started>=this.idleMs)return 'no_speech';
  return null;
 }
}

// One local recording. Recognition/upload is owned by the caller; no task or model execution here.
// Modes:
// - 'short': 15s hardware microphone check (Settings)
// - 'long': extended Voice Note recording in the composer (supports pause/resume)
// - 'call': long Voice Call turn (20-minute/eight-MiB guards; legacy bounded checks remain)
export class LocalVoiceCapture {
 constructor({onState=()=>{},onLevel=()=>{},mode='short',onPCM=null,onPreviewUnavailable=()=>{},unlimited=false,whisperBoost=true,activityFactory=null,onDetection=()=>{},onDiagnostic=()=>{},turnMode='patient',silenceMs=null,audioProfile='soft',transcriberFactory=null,extendedNotes=false}={}){if(!['short','long','call'].includes(mode))throw Error('Unsupported recording mode.');Object.assign(this,{onState,onLevel,mode,onPCM,onPreviewUnavailable,unlimited:Boolean(unlimited&&mode==='call'),whisperBoost,activityFactory,onDetection,onDiagnostic,turnMode,silenceMs,audioProfile,transcriberFactory,extendedNotes});this.done=false;this.started=false;}
 async start(device=''){
  if(this.started)throw Error('Start a new microphone check for each recording.');this.started=true;
  const result=new Promise(resolve=>this.resolve=resolve);
  this.onState('Waiting for microphone permission');
  try{
   this.stream=await navigator.mediaDevices.getUserMedia({audio:{deviceId:device?{exact:device}:undefined,echoCancellation:true,noiseSuppression:this.mode==='short'||this.audioProfile==='browser',autoGainControl:this.mode==='short'||this.audioProfile==='browser'}});
   if(this.done){this.release();return result;}
   for(const track of this.stream.getAudioTracks())track.onended=()=>this.finish({status:'failed',message:'Microphone disconnected. Start a new check when it is available.'});
   this.context=new AudioContext();await this.context.resume();if(this.done){this.release();return result;}
   const analyser=this.context.createAnalyser();analyser.fftSize=1024;this.audioSource=this.context.createMediaStreamSource(this.stream);
   let analysisInput=this.audioSource;
   if(typeof this.context.createBiquadFilter==='function'){const filter=this.inputFilter=this.context.createBiquadFilter();filter.type='highpass';filter.frequency.value=110;this.audioSource.connect(filter);analysisInput=filter;}
   analysisInput.connect(analyser);this.captureInput=analysisInput;
   let recordingStream=this.stream;
   if(this.whisperBoost&&this.mode!=='short'&&this.audioProfile!=='browser'&&typeof this.context.createMediaStreamDestination==='function'){
    const gain=this.whisperGain=this.context.createGain();gain.gain.value=4;analysisInput.connect(gain);this.captureInput=gain;
    if(typeof this.context.createDynamicsCompressor==='function'){const limiter=this.whisperCompressor=this.context.createDynamicsCompressor();limiter.threshold.value=-6;limiter.knee.value=6;limiter.ratio.value=12;gain.connect(limiter);this.captureInput=limiter;}
    const dest=this.recordingDestination=this.context.createMediaStreamDestination();this.captureInput.connect(dest);recordingStream=dest.stream;
   }
   const detectionAnalyser=this.context.createAnalyser();detectionAnalyser.fftSize=1024;this.captureInput.connect(detectionAnalyser);const detectionSamples=new Float32Array(1024);
   const mime=['audio/webm;codecs=opus','audio/webm'].find(t=>MediaRecorder.isTypeSupported(t));if(!mime)throw Error('This runtime cannot record WebM audio for local recognition.');
   const recorder=this.recorder=new MediaRecorder(recordingStream,{mimeType:mime,audioBitsPerSecond:32000}),parts=[];let size=0;
   this.captureStarted=performance.now();this.turnTranscriber=this.transcriberFactory?.();
   const extended=this.unlimited||(this.mode==='long'&&this.extendedNotes);this.extended=extended;const maxMs=extended?1200000:55000;
   const endpointOpts=this.mode==='long'?{manual:true,idleMs:Infinity,maxMs,threshold:.0015,minSpeechMs:180}:this.mode==='call'?{silenceMs:this.turnMode==='normal'?1800:5000,idleMs:8000,maxMs,manual:this.turnMode==='manual',callMode:true,unlimited:this.unlimited,preferNeural:!!this.activityFactory}:{};
   const detector=this.detector=this.mode==='call'&&['quiet','manual'].includes(this.turnMode)?new QuietTurnEndpoint(this.captureStarted,{manual:this.turnMode==='manual',maxMs,...(Number.isFinite(this.silenceMs)&&this.silenceMs>0?{silenceMs:this.silenceMs}:{})}):new SpeechEndpoint(this.captureStarted,endpointOpts),samples=new Float32Array(analyser.fftSize);
   this.activity=this.activityFactory?.({onResult:r=>{if(!this.done&&!this.stopReason){detector.observeActivity(r);this.onDetection('neural');}},onUnavailable:()=>{if(!this.done){detector.preferNeural=false;this.onDetection('energy');}}});this.onDetection(this.activity?'starting':'energy');
   recorder.ondataavailable=e=>{if(this.done)return;if(e.data.size){size+=e.data.size;if(size>8*1024*1024){this.finish({status:'failed',message:'The audio buffer is full. Nothing was submitted; please split this instruction.'});return;}parts.push(e.data);}};
   recorder.onerror=()=>this.finish({status:'failed',message:'Microphone recording failed. No instruction was submitted.'});
   recorder.onstop=()=>{if(this.done)return;const reason=this.stopReason;if(!this.extended&&(this.mode==='long'||this.mode==='call')&&performance.now()-this.captureStarted>60000){this.finish({status:'failed',message:'Recording exceeded 60 seconds while the app was delayed. No audio was submitted. Please record again.'});return;}if(!['speech_end','manual_end','time_limit'].includes(reason)){this.finish({status:reason==='no_speech'?'no_speech':'failed',message:reason==='no_speech'?'No clear speech was detected. Try again.':'Recording reached its time limit. Try a shorter sentence.'});return;}
    const blob=new Blob(parts,{type:mime});this.finish(blob.size?{status:'recorded',blob,bytes:blob.size,endpoint:reason,transcription:performance.now()-this.captureStarted<=55000?(this.turnTranscriber?.cancel(),undefined):this.turnTranscriber?.finish(),diagnostics:this.lastDiagnostic,...((this.mode==='long'||this.mode==='call')?{capture_limit_reached:reason==='time_limit'}:{})}:{status:'failed',message:'The recording was empty.'});};
   this.endRecording=reason=>{if(this.done||this.stopReason||!['recording','paused'].includes(recorder.state))return false;this.stopReason=reason;this.onDiagnostic({...this.lastDiagnostic,endpoint:reason,quietMs:this.detector?.quietMs||0,elapsedMs:Math.round(performance.now()-this.captureStarted)});clearInterval(this.timer);this.timer=null;this.onState('Finishing recording');this.stopTimer=setTimeout(()=>this.finish({status:'failed',message:'Recording could not finish. Please retry.'}),2000);try{if(recorder.state==='recording'&&typeof recorder.requestData==='function')recorder.requestData();}catch{}if(this.previewNode){this.flushing=true;let timer;const stop=()=>{if(!this.flushing)return;this.flushing=false;clearTimeout(timer);this.flushDone=null;if(recorder.state==='recording'||recorder.state==='paused')recorder.stop();};this.flushDone=stop;timer=setTimeout(stop,150);this.previewNode.port.postMessage({flush:true});}else recorder.stop();return true;};
   recorder.start(250);if(this.onPCM||this.activity||this.turnTranscriber){this.previewTimer=setTimeout(()=>{if(!this.done&&!this.stopReason&&!this.previewReceived){this.onPreviewUnavailable();this.turnTranscriber?.unavailable();this.activity?.cancel();this.detector.preferNeural=false;this.onDetection('energy');}},3000);this.startPreview().catch(()=>{clearTimeout(this.previewTimer);if(!this.done){this.onPreviewUnavailable();this.turnTranscriber?.unavailable();this.activity?.cancel();this.detector.preferNeural=false;this.onDetection('energy');}});}this.onState(this.mode==='long'?'Listening — pauses are allowed; choose Finish recording when done':this.mode==='call'?'Listening — speak naturally (short or detailed instructions)':'Listening — say one short sentence, then pause');
   this.timer=setInterval(()=>{if(this.done||this.stopReason)return;if(this.paused){if(performance.now()-this.captureStarted>=maxMs)this.endRecording('time_limit');return;}analyser.getFloatTimeDomainData(samples);const rms=Math.sqrt(samples.reduce((sum,x)=>sum+x*x,0)/samples.length);this.onLevel(Math.min(1,rms*20));if(this.whisperGain&&rms>.0001&&detector.isSpeaking){const target=Math.max(1,Math.min(8,.045/rms));const value=this.whisperGain.gain.value+(target-this.whisperGain.gain.value)*.08;if(this.whisperGain.gain.setTargetAtTime)this.whisperGain.gain.setTargetAtTime(value,this.context.currentTime,.04);else this.whisperGain.gain.value=value;}const now=performance.now();if(this.lastPCMAt&&now-this.lastPCMAt>1500&&!this.pcmGap){this.pcmGap=true;this.turnTranscriber?.unavailable();this.activity?.cancel();detector.preferNeural=false;this.onDetection('energy');}detectionAnalyser.getFloatTimeDomainData(detectionSamples);const detectionRms=Math.sqrt(detectionSamples.reduce((sum,x)=>sum+x*x,0)/detectionSamples.length);const reason=detector.sample(detector instanceof QuietTurnEndpoint?rms:detectionRms,now);if(!this.lastDiagnosticAt||now-this.lastDiagnosticAt>=500){this.lastDiagnosticAt=now;this.lastDiagnostic={rms,processedRms:detectionRms,db:Math.round(20*Math.log10(Math.max(rms,1e-8))),gain:this.whisperGain?.gain.value||1,noiseFloor:detector.noiseFloor,quietMs:detector.quietMs||0,lastActivityMs:detector.last===null?null:Math.round(detector.last-this.captureStarted),clipping:samples.some(x=>Math.abs(x)>.98),detector:detector.neural&&now-detector.neural.observedAt<2500?'neural':'energy',speech:!!detector.isSpeaking,elapsedMs:Math.round(now-this.captureStarted),endpoint:reason||null};this.onDiagnostic(this.lastDiagnostic);}if(reason)this.endRecording(reason);},50);
  }catch{this.finish({status:'failed',message:'Microphone could not start. Check its permission and selected device, then retry.'});}
  return result;
 }
 async startPreview(){
  if(!this.context.audioWorklet||typeof AudioWorkletNode==='undefined')throw Error('Audio preview unavailable.');
  await this.context.audioWorklet.addModule('pcm-worklet.js');if(this.done)return;
  const node=this.previewNode=new AudioWorkletNode(this.context,'pcm-capture');
  node.port.onmessage=e=>{if(e.data?.flushed){this.flushDone?.();return;}if(!this.done&&!this.paused&&(!this.stopReason||this.flushing)&&e.data?.pcm){this.previewReceived=true;this.lastPCMAt=performance.now();if(this.previewTimer)clearTimeout(this.previewTimer);this.activity?.push(e.data.pcm);this.turnTranscriber?.push(e.data.pcm);this.onPCM?.(e.data.pcm,this.detector?.hadSpeech===true&&(this.detector?.isSpeaking??true));}};
  this.previewGain=this.context.createGain();this.previewGain.gain.value=0;
  (this.captureInput||this.audioSource).connect(node);node.connect(this.previewGain);this.previewGain.connect(this.context.destination);
 }
 release(){this.activity?.cancel();this.inputFilter?.disconnect?.();this.recordingDestination?.disconnect?.();for(const t of this.recordingDestination?.stream?.getTracks?.()||[])t.stop();if(this.previewNode){this.previewNode.port.onmessage=null;this.previewNode.disconnect();}this.previewGain?.disconnect();this.whisperGain?.disconnect?.();this.whisperCompressor?.disconnect?.();clearInterval(this.timer);clearTimeout(this.stopTimer);clearTimeout(this.previewTimer);if(this.recorder){this.recorder.ondataavailable=this.recorder.onstop=this.recorder.onerror=null;if(['recording','paused'].includes(this.recorder.state))this.recorder.stop();}for(const t of this.stream?.getTracks()||[]){t.onended=null;t.stop();}this.context?.close().catch(()=>{});}
 finish(result){if(this.done)return;if(result.status!=='recorded')this.turnTranscriber?.cancel();this.done=true;this.release();this.onLevel(0);this.resolve?.(result);}
 pauseRecording(){if(this.mode!=='long'||this.done||this.stopReason||this.paused||this.recorder?.state!=='recording')return false;try{this.recorder.pause();this.paused=true;this.onLevel(0);this.onState('Paused recording');return true;}catch{return false;}}
 resumeRecording(){if(!this.paused||this.done||this.stopReason)return false;try{this.recorder.resume();this.paused=false;this.onState('Listening — pauses are allowed; choose Finish recording when done');return true;}catch{return false;}}
 finishRecording(){if(this.mode!=='long'&&this.mode!=='call')return false;return this.endRecording?.('manual_end')||false;}
 cancel(){this.turnTranscriber?.cancel();this.finish({status:'cancelled'});}
}

export async function checkLocalRecognition({call,capture,device='',language='en',isCurrent=()=>true,onState=()=>{},recognize=null,input='local'}){
 const cancelled=()=>({status:'cancelled'});
 if(!['auto','en','ur'].includes(language))throw Error('Choose a supported recognition language.');
 const health=input==='groq'?await call('GET','/provider/groq/status'):await call('GET','/health');if(!isCurrent())return cancelled();
 if(input==='groq'&&!health.configured){const e=Error('Groq API key needed for fast cloud voice input.');e.code='GROQ_VOICE_KEY_MISSING';throw e;}
 if(input!=='groq'&&!health.voice_ready){const e=Error('Offline voice model is not installed on this PC. Switch to free Groq Voice for instant speech-to-text.');e.code='LOCAL_VOICE_MISSING';throw e;}
 const result=await capture.start(device);if(!isCurrent())return cancelled();if(result.status!=='recorded')return result;
 onState(input==='groq'?'Transcribing your recording…':'Recognizing locally — this may take a moment');
 const bytes=Array.from(new Uint8Array(await result.blob.arrayBuffer()));if(!isCurrent())return cancelled();
 if(!bytes.length||bytes.length>8*1024*1024)throw Error('Recording size is outside the local limit.');
 const chunked=await result.transcription;const response=chunked||await (recognize?recognize({bytes,language}):call('POST','/voice',{bytes,language}));if(!isCurrent())return cancelled();
 if(response?.cancelled)return cancelled();
 if(!response||typeof response!=='object'||typeof response.text==='string'&&response.text.length>16000)throw Error('Local recognition returned an invalid result. Please retry.');
 if(response.needs_repeat||typeof response.text!=='string'||!response.text.trim())return {status:'needs_repeat',text:response.candidate_text??response.raw_text??response.text??'',raw_text:response.raw_text,message:response.reason||'Recognition was uncertain. Review the captured text.'};
 return {status:'recognized',text:response.text,...(result.capture_limit_reached?{capture_limit_reached:true}:{})};
}
