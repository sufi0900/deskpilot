const assert=require('node:assert/strict');
(async()=>{
 const {GeminiAudioSession}=await import('../ui/gemini-audio.js');const calls=[];
 const s=new GeminiAudioSession({localTurnEnd:true,api:{geminiAudio(){},call:async(m,p)=>calls.push(p)},onLevel(){},onState(){},onError:e=>{throw Error(e)}});
 s.ready=true;s.resetSpeech();const chunk=level=>s.captureChunk({pcm:new ArrayBuffer(3200),level});
 for(let i=0;i<25;i++)chunk(.01);assert.equal(calls.length,0,'Silence alone cannot submit');
 for(let i=0;i<4;i++)chunk(.3);for(let i=0;i<10;i++)chunk(.01);assert.equal(calls.length,0,'Short pauses stay within the utterance');
 chunk(.3);for(let i=0;i<18;i++)chunk(.01);assert.deepEqual(calls,['/gemini/mute']);
 for(let i=0;i<25;i++)chunk(.01);assert.equal(calls.length,1,'Only one stream end per turn');
 s.autoBlocked=false;s.resetSpeech();for(let i=0;i<4;i++)chunk(.3);for(let i=0;i<18;i++)chunk(.01);assert.equal(calls.length,2,'Next turn can submit again');
 s.closed=true;chunk(.3);assert.equal(calls.length,2);
 console.log('Silence-only rejection, pauses, one stream end, next-turn reset and closed-session gating passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
