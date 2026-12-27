const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const worklet=fs.readFileSync('ui/pcm-worklet.js','utf8');
for(const rate of [16000,44100,48000]){
 let Capture;const chunks=[];class Processor{constructor(){this.port={postMessage:x=>chunks.push(x)};}}
 vm.runInNewContext(worklet,{AudioWorkletProcessor:Processor,sampleRate:rate,registerProcessor:(_name,ctor)=>Capture=ctor});
 const capture=new Capture();for(let i=0;i<rate;i+=128)capture.process([[new Float32Array(Math.min(128,rate-i)).fill(.25)]]);
 assert.equal(chunks.length,10);assert.equal(chunks[0].pcm.byteLength,3200);assert.equal(new DataView(chunks[0].pcm).getInt16(0,true),8191);assert.equal(chunks[0].level,1);
}
(async()=>{
 const {PCMPlayer,GeminiAudioSession}=await import('../ui/gemini-audio.js');
 const contexts=[],tracks=[{enabled:true,stopped:false,stop(){this.stopped=true;}}],calls=[];let callback;
 class Context{
  constructor(options){this.sampleRate=options.sampleRate;this.currentTime=0;this.destination={};this.closed=false;this.sources=[];this.audioWorklet={addModule:async()=>{}};contexts.push(this);}
  resume(){return Promise.resolve();}close(){this.closed=true;return Promise.resolve();}
  createBuffer(_channels,n,rate){return {duration:n/rate,getChannelData:()=>new Float32Array(n)};}
  createBufferSource(){const source={connect(){},disconnect(){},start(){this.started=true;},stop(){this.stopped=true;this.onended?.();}};this.sources.push(source);return source;}
  createGain(){return {gain:{value:1},connect(){},disconnect(){}};}createMediaStreamSource(){return {connect(){},disconnect(){}};}
 }
 global.AudioContext=Context;global.AudioWorkletNode=class{constructor(){this.port={};}connect(){}disconnect(){}};
 Object.defineProperty(global,'navigator',{value:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>tracks})}},configurable:true});
 const states=[];const api={onGemini:cb=>{callback=cb;return ()=>callback=null;},call:async(m,p)=>{calls.push(p);return {};},geminiAudio:bytes=>calls.push(bytes)};
 const session=new GeminiAudioSession({api,echoSafe:false,onState:s=>states.push(s),onLevel(){},onEvent(){},onError:e=>{throw Error(e);}});await session.start();assert(session.ready);
 session.node.port.onmessage({data:{pcm:new ArrayBuffer(3200),level:.5}});assert(calls.some(Array.isArray));
 callback({type:'audio',data:Buffer.alloc(480).toString('base64')});assert(contexts[1].sources[0].started);
 callback({type:'interrupted'});assert(contexts[1].sources[0].stopped);
 await session.mute();assert.equal(tracks[0].enabled,false);assert(calls.includes('/gemini/mute'));await session.mute();assert.equal(tracks[0].enabled,true);
 await session.end();assert(tracks[0].stopped);assert(contexts.every(c=>c.closed));assert.equal(callback,null);assert.equal(states.at(-1),'Session ended');
 const safeSession=new GeminiAudioSession({api,echoSafe:true,cooldownMs:10,onState:s=>states.push(s),onLevel(){},onEvent(){},onError:e=>{throw Error(e);}});await safeSession.start();
 const playback=contexts.at(-1);callback({type:'audio',data:Buffer.alloc(480).toString('base64')});assert.equal(tracks[0].enabled,false);
 const before=calls.filter(Array.isArray).length;safeSession.node.port.onmessage({data:{pcm:new ArrayBuffer(3200),level:.5}});assert.equal(calls.filter(Array.isArray).length,before);
 playback.sources.at(-1).onended();assert.equal(tracks[0].enabled,false,'a gap between chunks must not reopen the mic');
 callback({type:'audio',data:Buffer.alloc(480).toString('base64')});callback({type:'turnComplete'});assert.equal(tracks[0].enabled,false);
 playback.sources.at(-1).onended();await new Promise(r=>setTimeout(r,25));assert.equal(tracks[0].enabled,true);assert(calls.includes('/gemini/unmute'));
 callback({type:'audio',data:Buffer.alloc(480).toString('base64')});await safeSession.mute();callback({type:'turnComplete'});playback.sources.at(-1).onended();await new Promise(r=>setTimeout(r,25));assert.equal(tracks[0].enabled,false,'manual mute must survive automatic resume');await safeSession.mute();assert.equal(tracks[0].enabled,true);
 callback({type:'audio',data:Buffer.alloc(480).toString('base64')});callback({type:'turnComplete'});playback.sources.at(-1).onended();await safeSession.end();await new Promise(r=>setTimeout(r,25));assert.equal(tracks[0].enabled,false,'ending during cooldown must never reopen the mic');
 for(const echoSafe of [false,true]){
 const hybrid=new GeminiAudioSession({api,echoSafe,cooldownMs:1,onState:s=>states.push(s),onLevel(){},onEvent(){},onError:e=>{throw Error(e);}});await hybrid.start();
 for(let turn=0;turn<3;turn++){
 callback({type:'pipeline',stage:'ChatGPT reasoning'});assert.equal(tracks[0].enabled,false);
 callback({type:'audio',data:Buffer.alloc(480).toString('base64')});callback({type:'turnComplete'});
 contexts.at(-1).sources.at(-1).onended();await new Promise(r=>setTimeout(r,10));
 assert.equal(tracks[0].enabled,true,'combined mode must resume listening after every turn, including headphones');
 }
 await hybrid.end();
 }
 const backlogContext=new Context({sampleRate:24000});let cleared=false;const bounded=new PCMPlayer(backlogContext,()=>{},()=>{cleared=true;});bounded.next=61;bounded.push(Buffer.alloc(480).toString('base64'));assert(cleared&&bounded.sources.size===0,'Over-limit new audio must be rejected without scheduling it');
 console.log('Speaker-safe gating, chunk gaps, tail delay, manual mute and end-during-resume passed.');
 console.log('PCM resampling/encoding, streamed playback, interruption, mic mute and session cleanup passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
