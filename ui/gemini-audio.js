export class PCMPlayer{
 constructor(context,onPlaying=()=>{},onBacklog=()=>{}){this.context=context;this.onPlaying=onPlaying;this.onBacklog=onBacklog;this.sources=new Set();this.next=0;}
 push(base64){const raw=atob(base64);if(raw.length%2||raw.length>2*1024*1024)throw Error('Invalid Gemini audio chunk.');const count=raw.length/2;if(!count)return;
  if(this.context.state==='suspended')this.context.resume().catch(()=>{});
  // Replies may arrive as one buffered burst after verification; retain already queued speech.
  if(Math.max(0,this.next-this.context.currentTime)+count/24000>60){if(!this.backlogNotified){this.backlogNotified=true;this.onBacklog();}return;}
  const buffer=this.context.createBuffer(1,count,24000),channel=buffer.getChannelData(0);
  for(let i=0;i<count;i++){let v=raw.charCodeAt(i*2)|(raw.charCodeAt(i*2+1)<<8);if(v>=32768)v-=65536;channel[i]=v/32768;}
  const source=this.context.createBufferSource();source.buffer=buffer;source.connect(this.context.destination);this.sources.add(source);source.onended=()=>{this.sources.delete(source);if(!this.sources.size)this.onPlaying(false);};
  const when=Math.max(this.context.currentTime+.02,this.next);this.next=when+buffer.duration;source.start(when);this.onPlaying(true);
 }
 clear(){for(const s of this.sources){try{s.stop();}catch{}s.disconnect();}this.sources.clear();this.next=0;this.backlogNotified=false;this.onPlaying(false);}
}
export class GeminiAudioSession{
 constructor({api,startSettings,device,outputDevice,onState,onLevel,onEvent,onError,echoSafe=true,cooldownMs=1500,localTurnEnd=false,speechOutput=null}){Object.assign(this,{api,startSettings,device,outputDevice,onState,onLevel,onEvent,onError,echoSafe,cooldownMs,localTurnEnd,speechOutput});this.generatedEpoch=0;this.closed=false;this.ready=false;this.muted=false;this.autoBlocked=false;this.turnDone=false;this.playing=false;this.resumeEpoch=0;}
 updateInput(){this.stream?.getTracks().forEach(t=>t.enabled=!this.closed&&!this.muted&&!this.autoBlocked);if(this.muted||this.autoBlocked)this.onLevel(0);}
 resetSpeech(){this.speechMs=0;this.quietMs=0;this.noiseFloor=.02;}
 captureChunk(data){
  if(this.closed||!this.ready||this.muted||this.autoBlocked)return;
  this.onLevel(data.level);this.api.geminiAudio(Array.from(new Uint8Array(data.pcm)));
  if(!this.localTurnEnd)return;
  const ms=data.pcm.byteLength/32,level=Number(data.level)||0;
  const threshold=Math.max(.08,Math.min(.35,(this.noiseFloor??.02)*2.5));
  if(level>threshold){this.speechMs=(this.speechMs||0)+ms;this.quietMs=0;}
  else {this.quietMs=(this.quietMs||0)+ms;if(!this.speechMs)this.noiseFloor=Math.min(.12,(this.noiseFloor??.02)*.95+level*.05);}
  if(this.speechMs>=300&&this.quietMs>=1800){
   this.autoBlocked=true;this.turnDone=false;this.updateInput();this.onState('Finishing your voice input');
   this.api.call('POST','/gemini/mute').catch(e=>{if(!this.closed){this.onError(e.message);this.end();}});
  }
 }
 showState(){if(this.closed)return;this.onState(this.playing?(this.echoSafe?'Speaking — microphone paused':'Speaking — you can interrupt'):this.autoBlocked?'Waiting for reply audio to finish':this.muted?'Microphone muted':'Listening');}
 blockForReply(){if(!this.echoSafe)return;this.resumeEpoch++;clearTimeout(this.resumeTimer);
  if(!this.autoBlocked){this.turnDone=false;this.autoBlocked=true;this.updateInput();this.api.call('POST','/gemini/pause').catch(e=>{this.onError(e.message);this.end();});}
 }
 maybeResume(){if(this.closed||!this.autoBlocked||!this.turnDone||this.player?.sources.size||this.generatedPending)return;
  clearTimeout(this.resumeTimer);const epoch=++this.resumeEpoch;
  this.resumeTimer=setTimeout(async()=>{
   if(this.closed||epoch!==this.resumeEpoch||this.player?.sources.size||!this.turnDone)return;
   try{
    if(!this.muted)await this.api.call('POST','/gemini/unmute');
    if(this.closed||epoch!==this.resumeEpoch)return;
    this.autoBlocked=false;this.resetSpeech();this.updateInput();this.showState();
   }catch(e){this.onError(e.message);this.end();}
  },this.echoSafe?this.cooldownMs:0);
 }

 async start(){
  try{
   this.onState('Connecting');this.unsubscribe=this.api.onGemini(event=>this.event(event));
   this.stream=await navigator.mediaDevices.getUserMedia({audio:{deviceId:this.device?{exact:this.device}:undefined,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
   if(this.closed){this.stream.getTracks().forEach(t=>t.stop());return;}
   this.capture=new AudioContext({sampleRate:16000});this.playback=new AudioContext({sampleRate:24000});if(this.outputDevice){if(typeof this.playback.setSinkId!=='function')throw Error('This runtime cannot select that speaker. Choose the system default.');await this.playback.setSinkId(this.outputDevice);}await Promise.all([this.capture.resume(),this.playback.resume()]);
   for(const track of this.stream.getAudioTracks?.()||[])track.onended=()=>{if(!this.closed){this.onError('Microphone disconnected. Reconnect and start a new session; no actions were replayed.');this.end();}};
   await this.capture.audioWorklet.addModule('./pcm-worklet.js');if(this.closed)return;
   this.player=new PCMPlayer(this.playback,playing=>{if(this.closed)return;this.playing=playing;this.showState();if(!playing)this.maybeResume();},()=>this.onEvent({type:'notice',message:'This reply exceeds the voice playback limit. Its full text remains in chat; the session is still connected.'}));
   this.source=this.capture.createMediaStreamSource(this.stream);this.node=new AudioWorkletNode(this.capture,'pcm-capture');this.silent=this.capture.createGain();this.silent.gain.value=0;
   this.source.connect(this.node);this.node.connect(this.silent);this.silent.connect(this.capture.destination);
   this.resetSpeech();this.node.port.onmessage=event=>this.captureChunk(event.data);
   const connected=await this.api.call('POST','/gemini/start',this.startSettings);if(this.startSettings&&connected.reasoning!==this.startSettings.reasoning)throw Error('Reasoning provider did not match your selection. Session stopped.');if(this.closed){await this.api.call('POST','/gemini/stop');return;}
   this.ready=true;this.updateInput();this.showState();
  }catch(e){if(!this.closed)this.onError(e.message);await this.end();}
 }
 event(event){if(this.closed)return;if(event.type==='providerStatus')this.communicationFirst=event.communicationFirst===true;if(event.type==='transcript'&&event.role==='user'){this.suppressReply=false;this.voiceNoticeSent=false;this.receivedAudio=false;this.receivedReply=false;}if(event.type==='transcript'&&event.role==='assistant')this.receivedReply=true;if(this.suppressReply&&(event.type==='audio'||event.type==='transcript'&&event.role==='assistant'))return;
  if(event.type==='pipeline'&&/ reasoning$/i.test(event.stage||'')){this.autoBlocked=true;this.turnDone=false;this.updateInput();this.onState(event.stage+' — microphone paused');this.onEvent(event);}
  else if(event.type==='voiceUnavailable'){this.voiceNoticeSent=true;this.onEvent({type:'notice',category:'voice',code:event.code,message:event.message});}
  else if(event.type==='replyPending'){this.blockForReply();this.onState('Finishing your reply');}
  else if(event.type==='audio'){this.receivedAudio=true;this.blockForReply();if(this.speechOutput)return;try{this.player?.push(event.data);}catch(e){this.onError(e.message);this.end();}}
  else if(event.type==='inputRecovery'){this.player?.clear();this.speechOutput?.cancel();this.generatedEpoch++;this.generatedPending=false;this.generatedText='';this.playing=false;this.turnDone=true;this.maybeResume();this.onEvent(event);}
  else if(event.type==='interrupted'){this.player?.clear();this.speechOutput?.cancel();this.generatedEpoch++;this.generatedPending=false;this.generatedText='';this.playing=false;this.turnDone=true;this.maybeResume();}
  else if(event.type==='turnComplete'){if(event.interim)return;if(!this.speechOutput&&this.receivedReply&&!this.receivedAudio&&!this.suppressReply&&!this.voiceNoticeSent){this.voiceNoticeSent=true;this.onEvent({type:'notice',category:'voice',code:'VOICE_NO_AUDIO',message:'I couldn’t play the voice reply this time. Your result is above, and you can keep chatting.'});};if(this.speechOutput&&this.generatedText){const epoch=++this.generatedEpoch;const text=this.generatedText;this.generatedText='';this.generatedPending=true;this.playing=true;this.showState();this.onEvent(event);this.speechOutput.play(text).catch(e=>{if(!this.closed)this.onEvent({type:'notice',category:'voice',code:'VOICE_OUTPUT_FAILED',message:'Your reply is in chat, but local/generated speech did not play. '+e.message});}).finally(()=>{if(epoch!==this.generatedEpoch)return;this.generatedPending=false;this.playing=false;if(!this.closed){this.turnDone=true;this.maybeResume();this.showState();}});return;}this.turnDone=true;this.resetSpeech();this.maybeResume();this.onEvent(event);}
  else if(event.type==='error'){this.onError(event.message);this.end();}
  else if(event.type==='ended')this.end();
  else {if(this.speechOutput&&event.type==='transcript'&&event.role==='assistant')this.generatedText=(this.generatedText||'')+event.text;this.onEvent(event);}
 }
 interrupt(){if(this.communicationFirst)this.api.call('POST','/gemini/interrupt').catch(()=>{});this.suppressReply=true;this.player?.clear();this.speechOutput?.cancel();this.generatedEpoch++;this.generatedPending=false;this.generatedText='';this.playing=false;this.turnDone=true;this.maybeResume();this.showState();}
 async mute(){this.muted=!this.muted;this.updateInput();this.onLevel(0);if(this.muted)await this.api.call('POST','/gemini/mute');else if(!this.autoBlocked)await this.api.call('POST','/gemini/unmute');this.showState();return this.muted;}
 async end(){if(this.closed)return;this.closed=true;this.generatedEpoch++;this.ready=false;this.resumeEpoch++;clearTimeout(this.resumeTimer);this.unsubscribe?.();this.speechOutput?.cancel();if(this.node)this.node.port.onmessage=null;this.source?.disconnect();this.node?.disconnect();this.silent?.disconnect();this.stream?.getTracks().forEach(t=>t.stop());this.player?.clear();await Promise.all([this.capture?.close().catch(()=>{}),this.playback?.close().catch(()=>{}),this.api.call('POST','/gemini/stop').catch(()=>{})]);this.onLevel(0);this.onState('Session ended');}
}
