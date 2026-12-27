import {pcmWave} from './pcm-wave';
export {pcmWave};
// Provisional captions only: never history, an instruction, or model input.
// Stitch only literal word overlap. A visible ellipsis marks an unmatched window;
// this display is never used as the final instruction.
export function appendCaption(previous,next){
 if(!previous)return next;
 const a=previous.trim().split(/\s+/),b=next.trim().split(/\s+/);
 const normalize=s=>s.toLocaleLowerCase().replace(/^[\p{P}]+|[\p{P}]+$/gu,'');
 for(let n=Math.min(a.length,b.length,40);n>=2;n--){if(a.slice(-n).map(normalize).join(' ')===b.slice(0,n).map(normalize).join(' '))return [...a.slice(0,-n),...b].join(' ');}
 return previous+' … '+next;
}
export class TranscriptPreview{
 constructor({transcribe,onChange=()=>{},now=()=>performance.now(),intervalMs=1500,maxRequests=36,windowMs=8000,maxSamples=19200000}){
  Object.assign(this,{transcribe,onChange,now,intervalMs,maxRequests,maxSamples});
  this.windowSamples=Math.min(128000,Math.max(32000,Math.floor(windowMs*16/1600)*1600));
  this.epoch=0;this.inflight=null;this.active=false;
 }
 emit(status,extra={}){this.onChange({text:this.text,status,started:this.requests>0,...extra});}
 begin(){this.epoch++;this.active=true;this.finishing=false;this.chunks=[];this.samples=0;this.requests=0;this.limitNotice=false;this.lastAt=-Infinity;this.retryAt=0;this.lastSamples=0;this.windowStart=0;this.prefix='';this.text='';this.speech=false;this.emit('listening');}
 push(buffer,speech=true){
  if(!this.active||!(buffer instanceof ArrayBuffer)||buffer.byteLength!==3200||this.samples+1600>this.maxSamples)return;
  this.chunks.push(buffer.slice(0));this.samples+=1600;this.speech = speech;
  // Keep only the recent window in memory; final WebM capture remains separate.
  while(this.chunks.length*1600>this.windowSamples)this.chunks.shift();
  this.request();
 }
 request(){
  if(!this.active||!this.speech||this.inflight)return;
  if(this.requests>=this.maxRequests){if(!this.limitNotice){this.limitNotice=true;this.emit('limited');}return;}
  if(this.now()<this.retryAt||this.samples<16000||this.now()-this.lastAt<this.intervalMs||this.samples-this.lastSamples<16000)return;
  const generation=this.epoch,end=this.samples,start=end-this.chunks.length*1600;
  const bytes=pcmWave(this.chunks,this.chunks.length*1600);
  this.requests++;this.lastAt=this.now();this.lastSamples=end;this.emit('recognizing');
  const pending=Promise.resolve().then(()=>this.transcribe(bytes)).then(r=>{
   if(generation!==this.epoch||(!this.active&&!this.finishing))return;
   if(Number.isFinite(r?.retry_after_ms)){this.retryAt=this.now()+Math.min(60000,Math.max(1000,r.retry_after_ms));this.emit(this.finishing?'finalizing':'cooldown');return;}
   if(r?.needs_repeat||typeof r?.text!=='string'||!r.text.trim()||r.text.length>16000){this.emit(this.finishing?'finalizing':'listening');return;}
   if(start!==this.windowStart){this.prefix=this.text;this.windowStart=start;}
   this.text=appendCaption(this.prefix,r.text.trim()).slice(-16000);
   this.emit(this.finishing?'finalizing':'provisional');
  }).catch(()=>{if(generation===this.epoch&&(this.active||this.finishing)){this.requests=this.maxRequests;this.limitNotice=true;this.emit(this.finishing?'finalizing':'unavailable');}}).finally(()=>{
   if(this.inflight===pending)this.inflight=null;
   // Dispatch the newest available snapshot immediately, never a queued old one.
   if(this.active&&generation===this.epoch)this.request();
  });
  this.inflight=pending;
 }
 unavailable(){if(this.active){this.requests=this.maxRequests;this.limitNotice=true;this.emit('unavailable');}}
 async finish(){this.active=false;this.finishing=false;this.epoch++;this.emit('finalizing');this.chunks=[];this.samples=0;}
 cancel(){this.active=false;this.finishing=false;this.epoch++;this.chunks=[];this.samples=0;this.onChange(null);}
 rejected(raw,reason){this.onChange({text:raw||this.text,status:'needs_repeat',reason});}
 submitted(text){this.onChange({text:text||this.text,status:'submitted'});}
}
