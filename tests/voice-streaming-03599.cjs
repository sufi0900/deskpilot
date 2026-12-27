const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),esbuild=require('esbuild');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'voice99-'));
const load=(file,name)=>{const out=path.join(dir,name+'.cjs');esbuild.buildSync({entryPoints:[file],bundle:true,platform:'node',outfile:out});return require(out);};
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{try{
const {SpeechEndpoint,LocalVoiceCapture}=load('ui/local-voice-capture.js','capture');
const endpoint=new SpeechEndpoint(0,{callMode:true,preferNeural:true,silenceMs:5000,maxMs:20000});endpoint.observeActivity({speech:true,endAt:1000,observedAt:1000});for(let t=1050;t<15000;t+=50)assert.equal(endpoint.sample(.01,t),null,'stale neural VAD must not cut ongoing energy');assert.equal(endpoint.sample(0,20000),'speech_end');
const manual=new SpeechEndpoint(0,{manual:true,idleMs:8000,maxMs:1200000});assert.equal(manual.sample(0,60000),null);assert.equal(manual.sample(0,1200000),'time_limit');
const mic=new LocalVoiceCapture({mode:'long'});mic.endRecording=r=>r;assert.equal(mic.finishRecording(),'manual_end','manual Finish works without VAD speech');
const {TurnTranscriber}=load('ui/turn-transcriber.js','chunks');const pcm=new Int16Array(1600).buffer;
let requests=0;const chunks=new TurnTranscriber({chunkSeconds:2,overlapSeconds:.5,transcribe:async bytes=>{assert.equal(Buffer.from(bytes).toString('ascii',0,4),'RIFF');return {text:++requests===1?'Keep budget 3000 on Monday':'on Monday and do not delete files'};}});
for(let i=0;i<30;i++)chunks.push(pcm);const result=await chunks.finish();assert.equal(result.text,'Keep budget 3000 on Monday and do not delete files');assert(!result.needs_repeat);assert.equal(requests,2);
const uncertain=new TurnTranscriber({chunkSeconds:2,transcribe:async()=>({text:'',raw_text:'Do not delete D:\\Projects',needs_repeat:true})});uncertain.push(pcm);const retained=await uncertain.finish();assert.equal(retained.raw_text,'Do not delete D:\\Projects');assert(retained.needs_repeat);assert.equal(retained.text,'');
const stalled=new TurnTranscriber({timeoutMs:10,transcribe:()=>new Promise(()=>{})});stalled.push(pcm);assert((await stalled.finish()).needs_repeat);
const cancelled=new TurnTranscriber({transcribe:()=>new Promise(()=>{})});cancelled.push(pcm);const finishing=cancelled.finish();await tick();cancelled.cancel();assert((await finishing).needs_repeat);
const {TranscriptPreview}=load('ui/transcript-preview.js','preview');const preview=new TranscriptPreview({transcribe:()=>new Promise(()=>{})});preview.begin();for(let i=0;i<10;i++)preview.push(pcm);await tick();await preview.finish();assert(!preview.active,'hung captions do not block finalization');
const {StreamingVoiceActivity}=load('ui/voice-activity.js','vad');let frames=0;const events=[];const vad=new StreamingVoiceActivity({detect:async(bytes,meta)=>{assert.equal(bytes.length,16000);assert.equal(meta.sequence,frames++);return {available:true,sample_count:8000,last_speech_sample:8000,probability:.7};},onResult:r=>events.push(r)});for(let i=0;i<10;i++)vad.push(pcm);await tick();await tick();assert.equal(events.length,2);vad.cancel();
console.log('0.35.99: stale VAD fallback, manual rescue, ordered chunks, exact boundary merge, uncertainty retention, timeout/cancel, nonblocking captions, continuous PCM transport passed.');
}finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
