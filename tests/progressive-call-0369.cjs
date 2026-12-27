const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),os=require('os'),esbuild=require('esbuild');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'call369-'));const out=path.join(dir,'draft.cjs');esbuild.buildSync({entryPoints:['ui/speech-drafts.js'],bundle:true,platform:'node',outfile:out});const {SpeechDrafts}=require(out),tick=()=>new Promise(r=>setImmediate(r));
(async()=>{try{
 let now=0;const requests=[],changes=[];const draft=new SpeechDrafts({windowSeconds:6,intervalMs:1200,minFrames:12,minVoiceFrames:6,now:()=>now,transcribe:(bytes,options)=>new Promise(resolve=>requests.push({bytes,options,resolve})),onChange:x=>changes.push(x)});
 const feed=(n,voice=true)=>{for(let i=0;i<n;i++){now+=100;draft.push(new Int16Array(1600).buffer,voice);}};
 draft.begin();feed(12);await tick();assert.equal(requests.length,1,'early live preview starts during speech');requests[0].resolve({text:'I want a remote control card.'});await tick();assert.equal(changes.at(-1).text,'I want a remote control card.');
 feed(14);await tick();requests[1].resolve({text:'I want a remote control car. It should drive itself.'});await tick();assert.equal(changes.at(-1).text,'I want a remote control car. It should drive itself.','second sentence revises first in place');
 feed(14);await tick();requests[2].resolve({text:'I want a remote control car. It should drive itself. Make a plan.'});await tick();assert(!changes.at(-1).text.includes('card'));assert(!changes.at(-1).text.includes(' … '));
 feed(50,false);await tick();assert.equal(requests.length,3,'quiet audio never starts fresh ASR');
 draft.cancel();now=0;requests.length=0;draft.begin();
 // 40 chronological windows: old words retained, recent words revised, memory bounded.
 for(let i=1;i<=40;i++){
  feed(12);await tick();const req=requests.at(-1);assert(req);assert(req.bytes.length<=44+6*32000);
  const end=draft.count/10,start=Math.max(0,end-6),words=[];
  for(let k=Math.ceil(start);k<Math.floor(end);k++)words.push({word:'word'+k,start:k-start,end:k-start+.5});
  const text=words.map(w=>w.word).join(' ');req.resolve({text,words});await tick();
 }
 assert(changes.at(-1).text.startsWith('word0 word1 word2'),'early words survive every sliding window');assert(changes.at(-1).text.includes('word46'),'latest words arrive');const words=changes.at(-1).text.split(' ');assert.equal(new Set(words).size,words.length,'window overlap never duplicates words');assert(draft.frames.length<=60);
 feed(12);await tick();const late=requests.at(-1);assert(late.options.isCurrent());await draft.finish();assert(!late.options.isCurrent());const finalizing=changes.at(-1).text;late.resolve({text:'Late invented text'});await tick();assert.equal(changes.at(-1).text,finalizing);draft.submitted('Independent full final transcript.');assert.equal(changes.at(-1).text,'Independent full final transcript.');
 // Busy/limited previews back off; finalization is never held by an old promise.
 draft.begin();feed(12);await tick();requests.at(-1).resolve({retry_after_ms:30000});await tick();const n=requests.length;feed(100);await tick();assert.equal(requests.length,n);await draft.finish();assert.equal(changes.at(-1).status,'finalizing');
 console.log('0.36.9 progressive call: early display, contextual revisions, 40 timed rolling windows without loss/duplication, bounded memory, no silence requests, cooldown and late-preview suppression passed.');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
