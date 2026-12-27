const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('ui/speech-playback.js','utf8').replace('export class','class')+';globalThis.Playback=SpeechPlayback';
function harness({call,automatic=false}={}){
 const diagnostics=[],notices=[],audio=[],utterances=[],revoked=[];
 const ctx={Uint8Array,Blob,atob,setTimeout,clearTimeout,Date,
  URL:{createObjectURL:()=>`blob:${audio.length}`,revokeObjectURL:u=>revoked.push(u)},
  Audio:class{constructor(){audio.push(this);}play(){return Promise.resolve();}pause(){this.paused=true;}},
  SpeechSynthesisUtterance:class{constructor(text){this.text=text;}},
  speechSynthesis:{getVoices:()=>[{localService:true,lang:'en-US'}],speak:u=>utterances.push(u),cancel(){}}
 };vm.createContext(ctx);vm.runInContext(source,ctx);
 const requests=[];const player=new ctx.Playback(async(m,p,b)=>{requests.push({m,p,b});assert(p.startsWith('/speech-output/'),'Speech must not request task or model routes');return call?call(m,p,b):{};},{automatic,onDiagnostic:d=>diagnostics.push(d),onNotice:n=>notices.push(n)});
 return {player,requests,diagnostics,notices,audio,utterances,revoked};
}
const tick=()=>new Promise(r=>setImmediate(r));
const wav={audio:[{mime:'audio/wav',data:Buffer.from('fake audio for renderer fixture').toString('base64')}]};
(async()=>{
 // Explicit local selection must never become cloud speech, even in automatic mode.
 const failed=harness({automatic:true,call:async()=>{throw Error('PIPER_NOT_READY');}});
 await assert.rejects(()=>failed.player.play('The saved result remains uncertain.',{provider:'piper'}),/PIPER_NOT_READY/);
 assert.equal(failed.requests.length,1);assert.equal(failed.notices.length,0);assert.equal(failed.utterances.length,0);
 assert(!failed.diagnostics.some(x=>x.stage==='playback'&&x.status==='completed'));
 // Windows is also an explicit local choice; missing voices must not trigger cloud recovery.
 const missing=harness({automatic:true});const pendingMissing=missing.player.play('Local only.',{provider:'windows'});await tick();missing.utterances[0].onerror();await assert.rejects(()=>pendingMissing,/Windows speech failed/);assert.equal(missing.requests.length,0);
 // Generation is not playback. A normal browser ended event is required.
 const good=harness({call:async()=>wav});const job=good.player.play('Saved result verified.',{provider:'piper'});await tick();
 assert(!good.diagnostics.some(x=>x.stage==='playback'&&x.status==='completed'));good.audio[0].onended();const receipt=await job;
 assert.equal(receipt.status,'completed');assert.equal(receipt.audibility_verified,false);assert.equal(receipt.actions_replayed,false);assert.equal(good.revoked.length,1);
 // Cancellation cannot be interpreted as successful Windows playback.
 const win=harness();const stopped=win.player.play('Retained written reply.',{provider:'windows'});await tick();win.player.cancel();
 assert.equal((await stopped).status,'cancelled');assert(!win.diagnostics.some(x=>x.status==='completed'));
 // Late generation must not create audio after cancellation.
 let release;const late=harness({call:async(m,p)=>p.endsWith('/cancel')?{}:new Promise(r=>release=r)});
 const cancelled=late.player.play('Old reply.',{provider:'piper'});late.player.cancel();release(wav);
 assert.equal((await cancelled).status,'cancelled');assert.equal(late.audio.length,0);
 // Superseded cleanup cannot erase the active audio handle.
 const race=harness({call:async()=>wav});const first=race.player.play('First.',{provider:'piper'});await tick();
 const second=race.player.play('Second.',{provider:'piper'});await tick();assert.equal((await first).status,'cancelled');
 assert.equal(race.player.audio,race.audio[1]);race.player.cancel();assert(race.audio[1].paused);assert.equal((await second).status,'cancelled');
 // Playback failure after start must never replay through another voice.
 const broken=harness({automatic:true,call:async()=>wav});const bad=broken.player.play('Only once.',{provider:'piper'});await tick();broken.audio[0].onerror();await assert.rejects(()=>bad,/playback failed/);assert.equal(broken.requests.length,1);
 assert(fs.readFileSync('ui/AssistantSettings.jsx','utf8').includes("receipt?.status==='completed'"),'Preview success requires playback completion receipt');
 console.log('Local delivery: Piper stays local; ended/cancelled/failed remain distinct; late audio suppressed; replacement ownership and no task/model replay passed. Simulated audio only; Windows audibility pending.');
})().catch(e=>{console.error(e);process.exitCode=1;});
