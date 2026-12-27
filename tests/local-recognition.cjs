const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('ui/local-voice-capture.js','utf8').replace(/export class (\w+)/g,'globalThis.$1 = class $1').replace('export async function checkLocalRecognition','globalThis.checkLocalRecognition = async function checkLocalRecognition');
function harness({permission=null,finalData='final audio'}={}){
 let now=0,amplitude=0;const intervals=new Set(),timeouts=new Set(),recorders=[],track={stopped:false,stop(){this.stopped=true;}},stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
 const ctx={Blob,Uint8Array,Float32Array,console,performance:{now:()=>now},setInterval:f=>(intervals.add(f),f),clearInterval:f=>intervals.delete(f),setTimeout:f=>(timeouts.add(f),f),clearTimeout:f=>timeouts.delete(f),navigator:{mediaDevices:{getUserMedia:async()=>permission?permission:stream}},
 AudioContext:class{async resume(){}async close(){this.closed=true;}createAnalyser(){return {fftSize:1024,getFloatTimeDomainData:a=>a.fill(amplitude)};}createMediaStreamSource(){return {connect(){}};}},
 MediaRecorder:class{static isTypeSupported(t){return t.startsWith('audio/webm');}constructor(s,o){this.state='inactive';recorders.push(this);}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable?.({data:new Blob([finalData])});this.onstop?.();}}
 };vm.createContext(ctx);vm.runInContext(source,ctx);
 return {ctx,track,stream,recorders,intervals,timeouts,step(ms,value=0){amplitude=value;for(let t=0;t<ms;t+=50){now+=50;for(const f of [...intervals])f();}}};
}
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const h=harness(),Endpoint=h.ctx.SpeechEndpoint;
 let e=new Endpoint(0);assert.equal(e.sample(0,8000),'no_speech');e=new Endpoint(0);e.sample(.1,0);e.sample(.1,250);assert.equal(e.sample(0,1449),null);assert.equal(e.sample(0,1450),'speech_end');
 e=new Endpoint(0);e.sample(.1,50);e.sample(0,400);assert.equal(e.sample(0,8000),'no_speech');
 e=new Endpoint(0);for(let n=0;n<=15000;n+=50){const end=e.sample(.1,n);if(n===15000)assert.equal(end,'too_long');}
 const mic=new h.ctx.LocalVoiceCapture();const recording=mic.start();await tick();h.step(500,.1);h.step(1200);const r=await recording;
 assert.equal(r.status,'recorded');assert.equal(await r.blob.text(),'final audio','Must wait for final dataavailable before stop');assert(h.track.stopped);assert.equal(h.intervals.size,0);assert.equal(h.timeouts.size,0);
 const silent=harness(),smic=new silent.ctx.LocalVoiceCapture();const silence=smic.start();await tick();silent.step(8050);assert.equal((await silence).status,'no_speech');assert(silent.track.stopped);
 const long=harness(),lmic=new long.ctx.LocalVoiceCapture();const tooLong=lmic.start();await tick();long.step(15050,.1);assert.equal((await tooLong).status,'failed');
 let grant;const pending=harness({permission:new Promise(r=>grant=r)}),pmic=new pending.ctx.LocalVoiceCapture();const cancelled=pmic.start();pmic.cancel();grant(pending.stream);assert.equal((await cancelled).status,'cancelled');assert(pending.track.stopped);assert.equal(pending.recorders.length,0);
 const active=harness(),amic=new active.ctx.LocalVoiceCapture();const stopped=amic.start();await tick();amic.cancel();assert.equal((await stopped).status,'cancelled');assert(active.track.stopped);
 // Actual recognition orchestrator: only health + local /voice, no task/model/fallback routes.
 const calls=[];const call=async(m,p,b)=>{calls.push({m,p,b});if(p==='/health')return {voice_ready:true};assert.equal(p,'/voice');return {text:'My blue notebook is on the desk.',needs_repeat:false};};
 const capture={start:async()=>r};const answer=await h.ctx.checkLocalRecognition({call,capture,language:'en'});assert.equal(answer.status,'recognized');assert.equal(calls[1].b.language,'en');assert.equal(calls.length,2);
 const noSpeechCalls=[];await h.ctx.checkLocalRecognition({call:async(m,p)=>{noSpeechCalls.push(p);return {voice_ready:true};},capture:{start:async()=>({status:'no_speech'})}});assert.deepEqual(noSpeechCalls,['/health']);
 await assert.rejects(()=>h.ctx.checkLocalRecognition({call:async()=>({voice_ready:false}),capture:{start:()=>{throw Error('Must not open microphone');}}}),/Setup-Voice/);
 let current=true,reply;const late=h.ctx.checkLocalRecognition({call:async(m,p)=>p==='/health'?{voice_ready:true}:new Promise(r=>reply=r),capture,isCurrent:()=>current});await tick();current=false;reply({text:'Late transcript'});assert.equal((await late).status,'cancelled');
 const uncertain=await h.ctx.checkLocalRecognition({call:async(m,p)=>p==='/health'?{voice_ready:true}:{text:'invented',needs_repeat:true},capture});assert.equal(uncertain.status,'needs_repeat');assert.equal(uncertain.text,'invented','uncertain text is retained for review, never accepted');
 const ui=fs.readFileSync('ui/AssistantSettings.jsx','utf8');assert(ui.includes("c.input==='local'&&<LocalRecognitionCheck"));assert(!fs.readFileSync('ui/LocalRecognitionCheck.jsx','utf8').includes('/turn'));
 console.log('Local recognition: pause/silence/time limits, final audio chunk, stop/late permission cleanup, local-only transcription, uncertain/late result rejection and settings wiring passed. Simulated microphone/Whisper; owner accuracy pending.');
})().catch(e=>{console.error(e);process.exitCode=1;});
