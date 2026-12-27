import {pcmWave} from './pcm-wave';
// Ordered, bounded audio chunks, independent of disposable captions. No partial
// result may become a command. Audio remains in memory until review or cancellation.
export class TurnTranscriber {
 constructor({transcribe,onProgress=()=>{},chunkSeconds=24,overlapSeconds=1,timeoutMs=90000}={}){
  Object.assign(this,{transcribe,onProgress,timeoutMs});this.chunkFrames=Math.round(chunkSeconds*10);this.overlapFrames=Math.round(overlapSeconds*10);this.frames=[];this.jobs=[];this.results=[];this.active=true;this.chain=Promise.resolve();this.total=0;this.covered=0;this.timers=new Set();this.cancelWaiters=new Set();
 }
 push(buffer){if(!this.active||this.broken||buffer.byteLength!==3200)return;if(++this.total>12010){this.broken=true;return;}this.frames.push(buffer.slice(0));if(this.frames.length>=this.chunkFrames){this.enqueue(this.frames);this.covered=this.total;this.frames=this.frames.slice(-this.overlapFrames);}}
 enqueue(frames){const index=this.jobs.length,bytes=new Uint8Array(pcmWave(frames,frames.length*1600));this.jobs.push(bytes);
  this.chain=this.chain.then(async()=>{if(!this.active||this.drainExpired)return;let timer,cancel;try{
   const r=await Promise.race([Promise.resolve().then(()=>this.transcribe(Array.from(bytes))),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Recognition timed out; review or retry the retained recording.')),this.timeoutMs);this.timers.add(timer);}),new Promise((_,reject)=>{cancel=()=>reject(Error('Recording cancelled.'));this.cancelWaiters.add(cancel);})]);
   if(this.active){this.results[index]=r;this.onProgress({chunks:this.results.filter(Boolean).length,text:this.results.map(x=>x?.raw_text||x?.text||'').join(' ')});}
  }catch(e){if(this.active)this.results[index]={text:'',raw_text:'',needs_repeat:true,reason:e.message};}finally{clearTimeout(timer);this.timers.delete(timer);this.cancelWaiters.delete(cancel);this.jobs[index]=null;}});
 }
 unavailable(){this.broken=true;}
 async finish(){if(this.broken||this.total===0){this.cancel();return null;}if(this.total>this.covered)this.enqueue(this.frames);this.frames=[];let drainTimer;await Promise.race([this.chain,new Promise(resolve=>{drainTimer=setTimeout(()=>{this.drainExpired=true;for(const cancel of this.cancelWaiters)cancel();resolve();},120000);})]);clearTimeout(drainTimer);if(!this.active)return {text:'',needs_repeat:true,reason:'Recording cancelled.'};
  let text='',uncertain=!!this.drainExpired;const segments=[];
  for(let i=0;i<this.results.length;i++){const r=this.results[i]||{};let next=(r.raw_text||r.text||'').trim();if(r.needs_repeat)uncertain=true;if(!next){if(r.needs_repeat)segments.push({chunk:i,uncertain:true,reason:r.reason});continue;}
   if(text){const a=text.split(/\s+/),b=next.split(/\s+/),norm=s=>s.toLocaleLowerCase().replace(/[\p{P}]/gu,'');let overlap=0;for(let n=Math.min(40,a.length,b.length);n>=1;n--)if(a.slice(-n).map(norm).join(' ')===b.slice(0,n).map(norm).join(' ')){overlap=n;break;}
    // A missing overlap could mean dropped/changed boundary words. Retain both
    // sides for review instead of silently guessing a sentence.
    if(!overlap){uncertain=true;segments.push({chunk:i,uncertain:true,reason:'Review chunk boundary.'});}next=b.slice(overlap).join(' ');
   }text+=(text&&next?' ':'')+next;segments.push(...(r.segments||[]).map(s=>({...s,chunk:i})));
  }
  if(text.length>16000)uncertain=true;
  return {text:uncertain?'':text,raw_text:text,needs_repeat:uncertain,segments,reason:uncertain?'Review the retained transcript: an audio segment or chunk boundary was uncertain.':undefined,recognition:{quality:uncertain?'uncertain':'accepted',reviewed:false,chunks:this.results.length}};
 }
 cancel(){this.active=false;for(const cancel of this.cancelWaiters)cancel();this.cancelWaiters.clear();this.frames=[];this.jobs=[];for(const t of this.timers)clearTimeout(t);this.timers.clear();}
}
