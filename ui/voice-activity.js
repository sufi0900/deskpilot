// Local neural speech activity is independent of captions and the reasoning model.
// At most one 1-second PCM window in flight; retain only the most recent window.
export class VoiceActivity {
 constructor({detect,onResult=()=>{},onUnavailable=()=>{},now=()=>performance.now()}){Object.assign(this,{detect,onResult,onUnavailable,now});this.frames=[];this.samples=0;this.lastSamples=0;this.pending=null;this.active=true;this.epoch=0;this.failures=0;this.retryAt=0;}
 push(pcm){
  if(!this.active||!(pcm instanceof ArrayBuffer)||pcm.byteLength!==3200)return;
  this.frames.push(pcm.slice(0));if(this.frames.length>10)this.frames.shift();this.samples+=1600;
  if(this.frames.length<10||this.pending||this.now()<this.retryAt||this.samples-this.lastSamples<8000)return;
  this.lastSamples=this.samples;const at=this.now(),generation=this.epoch,bytes=new Uint8Array(32000);this.frames.forEach((f,i)=>bytes.set(new Uint8Array(f),i*3200));
  const pending=Promise.resolve().then(()=>this.detect(Array.from(bytes))).then(r=>{
   if(!this.active||generation!==this.epoch)return;
   if(r?.available===false){this.active=false;this.frames=[];this.onUnavailable();return;}
   if(r?.available!==true||!Number.isInteger(r.last_speech_sample)||r.last_speech_sample<0||r.last_speech_sample>16000)throw Error('Local voice detection unavailable.');
   if(this.now()-at>2500)throw Error('Local voice detection delayed.');
   this.failures=0;this.onResult({speech:r.last_speech_sample>0,endAt:at-(16000-r.last_speech_sample)/16,observedAt:this.now(),windowEndAt:at});
  }).catch(()=>{if(this.active&&generation===this.epoch){this.failures++;this.retryAt=this.now()+3000;if(this.failures>=3){this.active=false;this.frames=[];}this.onUnavailable();}}).finally(()=>{if(this.pending===pending)this.pending=null;});this.pending=pending;
 }
 cancel(){this.active=false;this.epoch++;this.frames=[];}
}

// Continuous ordered PCM, with a private neural state per recording. Under
// overload reset state rather than treating a gap as contiguous speech.
export class StreamingVoiceActivity {
 constructor({detect,onResult=()=>{},onUnavailable=()=>{},now=()=>performance.now()}){Object.assign(this,{detect,onResult,onUnavailable,now});this.frames=[];this.active=true;this.sequence=0;this.session=globalThis.crypto?.randomUUID?.()||'voice-'+Math.random().toString(36).slice(2);}
 push(pcm){if(!this.active||pcm.byteLength!==3200)return;this.frames.push(pcm.slice(0));if(this.frames.length>20){this.frames=this.frames.slice(-5);this.sequence+=2;this.onUnavailable();}this.pump();}
 pump(){if(!this.active||this.pending||this.frames.length<5)return;const frames=this.frames.splice(0,5),bytes=new Uint8Array(16000);frames.forEach((f,i)=>bytes.set(new Uint8Array(f),i*3200));const at=this.now()-this.frames.length*100,sequence=this.sequence++;this.pending=true;
  let timer;Promise.race([Promise.resolve().then(()=>this.detect(Array.from(bytes),{session:this.session,sequence})),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('VAD timeout')),2000);})]).then(r=>{if(!this.active)return;if(!r?.available||r.sample_count!==8000||!Number.isInteger(r.last_speech_sample)||r.last_speech_sample<0||r.last_speech_sample>8000)throw Error('VAD unavailable');this.onResult({speech:r.last_speech_sample>0,endAt:at-(8000-r.last_speech_sample)/16,observedAt:this.now(),windowEndAt:at,probability:r.probability});}).catch(()=>{if(this.active){this.sequence+=2;this.onUnavailable();}}).finally(()=>{clearTimeout(timer);this.pending=false;this.pump();});
 }
 cancel(){this.active=false;this.frames=[];}
}
