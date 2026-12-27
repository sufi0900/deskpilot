const assert=require('node:assert/strict');
(async()=>{
 const {GeminiAudioSession}=await import('../ui/gemini-audio.js');const calls=[];let forwarded=0;
 const s=new GeminiAudioSession({api:{geminiAudio(){forwarded++},call:async(m,p)=>{calls.push(p)}},onLevel(){},onState(){},onEvent(){},onError:e=>{throw Error(e)},cooldownMs:1});s.ready=true;s.resetSpeech();
 for(let turn=0;turn<3;turn++){
 for(let i=0;i<4;i++)s.captureChunk({pcm:new ArrayBuffer(3200),level:.5});
 for(let i=0;i<20;i++)s.captureChunk({pcm:new ArrayBuffer(3200),level:.01});
 assert.equal(s.autoBlocked,false);assert(!calls.includes('/gemini/mute'),'Automatic detection must not end the stream locally');
 s.blockForReply();assert.equal(s.autoBlocked,true);assert.equal(calls.at(-1),'/gemini/pause');
 s.event({type:'turnComplete'});await new Promise(r=>setTimeout(r,5));assert.equal(s.autoBlocked,false);
 }
 assert.equal(forwarded,72);s.blockForReply();s.muted=true;s.event({type:'inputRecovery'});await new Promise(r=>setTimeout(r,5));assert.equal(s.muted,true);
 s.closed=true;clearTimeout(s.resumeTimer);console.log('Native VAD repeated turns, playback-only pause and manual mute preservation passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
