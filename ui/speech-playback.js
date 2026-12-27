// Playback recovery never calls a reasoning endpoint or resubmits a task.
export class SpeechPlayback {
 constructor(call,{automatic=false,onNotice=()=>{},onDiagnostic=()=>{}}={}){Object.assign(this,{call,automatic,onNotice,onDiagnostic});this.epoch=0;this.audio=null;this.cooldownUntil=0;}
 static plainText(value){
  return String(value||'').replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g,' Code is available in the written answer. ')
   .replace(/!\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1')
   .replace(/^\s{0,3}#{1,6}\s+/gm,'').replace(/^\s*(?:[-*_]\s*){3,}$/gm,'')
   .replace(/^\s*(?:[-*+] |\d+[.)] |>[ ]?)/gm,'').replace(/(\*\*|__)([\s\S]*?)\1/g,'$2')
   .replace(/\*([^*\n]+)\*/g,'$1').replace(/`([^`]+)`/g,'$1').replace(/\|?\s*:?-{3,}:?\s*\|/g,' ')
   .replace(/\|/g,', ').replace(/\r?\n+/g,' ').replace(/\s+/g,' ').trim();
 }
 static deliveryText(value){const text=SpeechPlayback.plainText(value);return text.length>2000?text.slice(0,1900)+' The rest is available in chat.':text;}
 async play(text,settings={},events={}){
  text=SpeechPlayback.plainText(text);if(!events.fullReply&&text.length>2000){text=text.slice(0,1900)+' The rest is available in chat.';this.onNotice('Reading a shorter reply. Full text remains in chat.');}if(!text)return;
  this.stopLocal();const epoch=++this.epoch,started=Date.now();const attempt={anyPlayed:false};let firstAudioMs=null,lastVisible=0;
  const progress=(characters,phase)=>{if(epoch===this.epoch)events.onProgress?.({text,characters:lastVisible=Math.max(lastVisible,Math.min(text.length,characters)),phase});};
  const receipt=status=>({schema_version:1,status,provider:settings.provider||null,text_retained:true,actions_replayed:false,audibility_verified:false,first_audio_ms:firstAudioMs});
  const report=(stage,status,provider)=>{if(epoch!==this.epoch)return;if(stage==='playback'&&status==='started'&&firstAudioMs===null)firstAudioMs=Date.now()-started;this.onDiagnostic({stage,status,provider,elapsedMs:Date.now()-started});};
  const generated=async option=>{
   report('generation','started',option.provider);const segments=events.onProgress?(text.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g)||[text]).flatMap(s=>{const out=[];while(s.length>180){let at=s.lastIndexOf(' ',180);if(at<1)at=180;out.push(s.slice(0,at));s=s.slice(at);}if(s)out.push(s);return out;}):[text];let offset=0;
   const usePrefetch=Boolean(option.prefetchNext||events.prefetchNext);let prefetchPromise=null;
   for(let si=0;si<segments.length;si++){const segment=segments[si];if(epoch!==this.epoch)return;const segmentAt=text.indexOf(segment.trim(),offset);const begin=segmentAt<0?offset:segmentAt;
   const currentReq=prefetchPromise||this.call('POST','/speech-output/generate',{text:segment,...option});prefetchPromise=null;
   const r=await currentReq;if(epoch!==this.epoch)return;
   if(usePrefetch&&si+1<segments.length){prefetchPromise=this.call('POST','/speech-output/generate',{text:segments[si+1],...option}).catch(()=>null);}
   if(!Array.isArray(r.audio)||!r.audio.length)throw Error('Speech provider returned no audio.');
   report('generation','completed',option.provider);
   const chunkCount=r.audio.length;
   for(let ci=0;ci<chunkCount;ci++){const chunk=r.audio[ci];if(epoch!==this.epoch)return;if(chunk.mime!=='audio/wav'||typeof chunk.data!=='string')throw Error('Unsupported speech audio.');
    const chunkStart=begin+Math.floor((ci/chunkCount)*segment.length),chunkEnd=begin+Math.floor(((ci+1)/chunkCount)*segment.length),chunkText=segment.slice(chunkStart-begin,chunkEnd-begin);
    const bytes=Uint8Array.from(atob(chunk.data),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:chunk.mime}));
    let ownedAudio;try{await new Promise((resolve,reject)=>{const a=ownedAudio=new Audio(url);this.audio=a;let timer;let done=false;const finish=err=>{if(done)return;done=true;clearTimeout(timer);a.onended=a.onerror=a.ontimeupdate=a.onplaying=null;this.finish=null;err?reject(err):resolve();};this.finish=()=>finish();a.onplaying=()=>{if(epoch===this.epoch){attempt.anyPlayed=true;report('playback','started',option.provider);progress(chunkStart,'playing');}};a.ontimeupdate=()=>{if(Number.isFinite(a.duration)&&a.duration>0){const words=[...chunkText.matchAll(/\S+\s*/g)];const count=Math.min(words.length,Math.floor(words.length*a.currentTime/a.duration));const end=count?words[count-1].index+words[count-1][0].length:0;progress(chunkStart+end,'playing');}};a.onended=()=>{progress(chunkEnd,'playing');finish();};a.onerror=()=>finish(Error('Speech audio playback failed. Reply remains in chat.'));timer=setTimeout(()=>{a.pause();finish(Error('Speech playback timed out. Reply remains in chat.'));},120000);
     Promise.resolve().then(async()=>{if(settings.outputDevice){if(typeof a.setSinkId!=='function')throw Error('This runtime cannot select that speaker. Choose the system default.');await a.setSinkId(settings.outputDevice);}if(epoch!==this.epoch){finish();return;}await a.play();if(epoch!==this.epoch)return;attempt.anyPlayed=true;report('playback','started',option.provider);progress(chunkStart,'playing');}).catch(finish);
    });}finally{URL.revokeObjectURL(url);if(this.audio===ownedAudio)this.audio=null;}
   }offset=begin+segment.length;
   }
  };
  const run=async option=>option.provider==='windows'?this.windows(text,epoch,attempt,progress,report):generated(option);
  try{if(settings.provider==='windows'){await run(settings);if(epoch!==this.epoch)return receipt('cancelled');progress(text.length,'completed');report('playback','completed','windows');return receipt('completed');}
   if(this.automatic&&Date.now()<this.cooldownUntil)throw Error('Generated speech is cooling down.');
   await run(settings);if(epoch!==this.epoch)return receipt('cancelled');progress(text.length,'completed');report('playback','completed',settings.provider);return receipt('completed');
  }catch(e){if(epoch!==this.epoch)return receipt('cancelled');report('speech','failed',settings.provider);
   if(!this.automatic||['piper','windows'].includes(settings.provider)||attempt.anyPlayed||settings.outputDevice||settings.language&&settings.language!=='English')throw e;
   this.cooldownUntil=Date.now()+60000;let status=this.recoveryStatus||{};if(!this.recoveryStatus){try{status=await this.call('GET','/speech-output/status');this.recoveryStatus=status;}catch{this.recoveryStatus={};}}if(epoch!==this.epoch)return receipt('cancelled');
   const options=[];for(const provider of ['gemini','groq']){const cap=status.catalog?.[provider];if(provider!==settings.provider&&status.configured?.[provider]&&cap)options.push({provider,model:cap.models[0],voice:cap.voices[0],language:'English'});}options.push({provider:'windows'});
   for(const option of options){if(epoch!==this.epoch)return receipt('cancelled');try{this.onNotice('Voice recovery: using '+option.provider+' for this reply. Your saved selection is unchanged.');await run(option);if(epoch!==this.epoch)return receipt('cancelled');report('playback','completed',option.provider);return {...receipt('completed'),provider:option.provider};}catch(failure){if(epoch!==this.epoch)return receipt('cancelled');if(attempt.anyPlayed)throw failure;}}
   throw Error('Voice output is unavailable. Your reply is in chat; PC actions were not repeated.');
  }
 }
 async windows(text,epoch,attempt,progress=()=>{},report=()=>{}){const synth=globalThis.speechSynthesis;if(!synth)throw Error('Windows speech is unavailable. Your reply remains in chat.');if(/[\u0600-\u06ff\u0900-\u097f]/.test(text))throw Error('The selected Windows English voice cannot read this script. Your reply remains in chat.');
  const voices=()=>synth.getVoices().filter(v=>v.localService&&v.lang.toLowerCase().startsWith('en'));
  if(!voices().length)await new Promise(resolve=>{let timer;const done=()=>{clearTimeout(timer);synth.removeEventListener('voiceschanged',done);this.finish=null;resolve();};this.finish=done;synth.addEventListener('voiceschanged',done);timer=setTimeout(done,2000);});
  if(epoch!==this.epoch)return;if(!voices().length)throw Error('No installed English voice is available. Your reply remains in chat.');
  await new Promise((resolve,reject)=>{const u=new SpeechSynthesisUtterance(text);u.voice=voices()[0];u.lang=u.voice.lang;let timer,done=false;const finish=e=>{if(done)return;done=true;clearTimeout(timer);u.onend=u.onerror=u.onboundary=null;this.finish=null;e?reject(e):resolve();};this.finish=()=>finish();u.onstart=()=>{if(epoch===this.epoch){attempt.anyPlayed=true;report('playback','started','windows');progress(0,'playing');}};u.onboundary=e=>{if(Number.isInteger(e.charIndex))progress(e.charIndex,'playing');};u.onend=()=>finish();u.onerror=()=>finish(Error('Windows speech failed. Your reply remains in chat.'));timer=setTimeout(()=>{synth.cancel();finish(Error('Windows speech timed out. Your reply remains in chat.'));},120000);synth.speak(u);});
 }
 stopLocal(){this.audio?.pause();this.audio=null;this.finish?.();this.finish=null;globalThis.speechSynthesis?.cancel();}
 cancel(){this.epoch++;this.stopLocal();this.call('POST','/speech-output/cancel').catch(()=>{});}
}
