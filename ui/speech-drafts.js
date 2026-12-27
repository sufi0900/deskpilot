import {pcmWave} from './pcm-wave';
const normalize=s=>String(s||'').toLocaleLowerCase().replace(/[^\p{L}\p{N}']+/gu,' ').trim();
const join=rows=>rows.map(w=>w.text).join(' ').replace(/\s+([,.;:!?])/g,'$1').trim();
function mergeOverlap(previous,next){
 if(!previous)return next;
 const a=previous.split(/\s+/),b=next.split(/\s+/);
 for(let n=Math.min(a.length,b.length,80);n>=2;n--)if(a.slice(-n).map(normalize).join(' ')===b.slice(0,n).map(normalize).join(' '))return [...a.slice(0,-n),...b].join(' ');
 // Unsupported/untimed providers: visibly mark an uncertain join rather than
 // silently deleting an earlier sentence. Final recognition remains independent.
 return previous+' … '+next;
}
function keepPrefix(previous,rows,start){
 // Keep a boundary-crossing word if the new decoder starts after it. A crop
 // through a word must not erase the word already seen in an earlier window.
 return previous.filter(w=>w.end<=start||(w.start<start&&(!rows.length||rows[0].start>=w.end)));
}
function timedWords(result,start,seconds){
 const words=Array.isArray(result.words)&&result.words.length?result.words:(result.segments||[]).flatMap(s=>s.words||[]);
 if(!words.length||normalize(words.map(w=>w.word).join(' '))!==normalize(result.text))return null;
 let last=-1;const rows=[];
 for(const w of words){if(!Number.isFinite(w.start)||!Number.isFinite(w.end)||w.start<0||w.end<w.start||w.start<last||w.end>seconds+.5)return null;last=w.start;rows.push({text:w.word.trim(),start:start+w.start,end:start+w.end});}
 return rows;
}
// Live call display only. Overlapping snapshots revise recent sentences; timed
// words retain the earlier prefix as the acoustic window advances. No draft is
// submitted to history, a reasoning model, or a PC action.
export class SpeechDrafts{
 constructor({transcribe,onChange=()=>{},now=()=>performance.now(),intervalMs=3200,windowSeconds=24,minFrames=12,minVoiceFrames=6}={}){
  Object.assign(this,{transcribe,onChange,now,intervalMs,minFrames,minVoiceFrames});this.maxFrames=Math.min(300,Math.max(20,Math.round(windowSeconds*10)));this.epoch=0;this.pending=null;
 }
 begin(){this.epoch++;this.active=true;this.pending=null;this.frames=[];this.count=0;this.voiceCount=0;this.lastVoiceCount=0;this.lastAt=-Infinity;this.retryAt=0;this.failures=0;this.text='';this.rows=null;this.windowStart=0;this.prefix='';this.onChange({text:'',status:'listening',started:true});}
 push(frame,speech=false){
  if(!this.active||frame.byteLength!==3200)return;
  this.frames.push(frame.slice(0));this.count++;if(this.frames.length>this.maxFrames)this.frames.shift();if(speech)this.voiceCount++;
  if(!speech||this.pending||this.voiceCount-this.lastVoiceCount<this.minVoiceFrames||this.frames.length<this.minFrames||this.now()-this.lastAt<this.intervalMs||this.now()<this.retryAt)return;
  const generation=this.epoch,start=(this.count-this.frames.length)/10,seconds=this.frames.length/10,audio=pcmWave(this.frames,this.frames.length*1600),current=()=>this.active&&generation===this.epoch;
  this.lastAt=this.now();this.lastVoiceCount=this.voiceCount;
  const pending=Promise.resolve().then(()=>current()?this.transcribe(audio,{isCurrent:current}):null).then(r=>{
   if(!current())return;
   if(Number.isFinite(r?.retry_after_ms)){this.retryAt=this.now()+Math.min(60000,Math.max(1000,r.retry_after_ms));this.onChange({text:this.text,status:'cooldown',started:true});return;}
   if(r?.needs_repeat||r?.rejected||typeof r?.text!=='string'||!r.text.trim()||r.text.length>16000)return;
   const rows=timedWords(r,start,seconds);let next;
   if(start===0){next=r.text.trim();this.prefix='';}
   else if(rows&&this.rows){const kept=keepPrefix(this.rows,rows,start);next=join([...kept,...rows]);this.prefix=join(kept);}
   else if(start===this.windowStart){next=[this.prefix,r.text.trim()].filter(Boolean).join(' ');}
   else{next=mergeOverlap(this.text,r.text.trim());this.prefix=next.slice(0,Math.max(0,next.length-r.text.trim().length)).trim();}
   const old=this.text.split(/\s+/),fresh=next.split(/\s+/);let stable=0;while(stable<old.length&&stable<fresh.length&&normalize(old[stable])===normalize(fresh[stable]))stable++;
   this.rows=rows?(this.rows&&start>0?[...keepPrefix(this.rows,rows,start),...rows]:rows):null;
   this.windowStart=start;this.failures=0;this.text=next.slice(-16000);
   this.onChange({text:this.text,status:'provisional',stableText:fresh.slice(0,stable).join(' '),started:true,windowed:start>0});
  }).catch(()=>{if(current()){this.failures++;this.retryAt=this.now()+Math.min(60000,5000*2**Math.min(this.failures,4));this.onChange({text:this.text,status:'cooldown',started:true});}}).finally(()=>{if(this.pending===pending)this.pending=null;});
  this.pending=pending;
 }
 async finish(){if(!this.active)return;this.active=false;this.epoch++;this.frames=[];this.onChange({text:this.text,status:'finalizing',started:true});}
 rejected(text,reason){this.onChange({text,status:'needs_repeat',reason,started:true});}
 submitted(text){this.onChange({text,status:'submitted',started:true});}
 unavailable(){this.active=false;this.epoch++;this.frames=[];this.onChange({text:this.text,status:'unavailable',started:true});}
 cancel(){this.active=false;this.epoch++;this.frames=[];this.onChange(null);}
}
