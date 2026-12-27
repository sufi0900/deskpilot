const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const {providerError}=require('../desktop/speech-output.cjs');
(async()=>{
 const e=await providerError({status:400,json:async()=>({error:{message:'Accept model terms for gsk_privatekey'}})},'groq','gsk_privatekey');
 assert(e.message.includes('Accept model terms'));assert(!e.message.includes('gsk_privatekey'));
 const quota=await providerError({status:429,json:async()=>({error:{message:'Quota exhausted'}})},'gemini','key');assert(quota.message.includes('quota'));
 const source=fs.readFileSync('ui/speech-playback.js','utf8').replace('export class','class')+';globalThis.Playback=SpeechPlayback';
 let urls=[],revoked=[],spoken=[],notices=[],requests=0,fail=false;
 const context={Uint8Array,Blob,atob,setTimeout,clearTimeout,Date,URL:{createObjectURL:()=>{const u='blob:test-'+urls.length;urls.push(u);return u;},revokeObjectURL:u=>revoked.push(u)},Audio:class{constructor(url){assert(url.startsWith('blob:'));}play(){queueMicrotask(()=>this.onended?.());return Promise.resolve();}pause(){}},SpeechSynthesisUtterance:class{constructor(t){this.text=t;}},speechSynthesis:{getVoices:()=>[{localService:true,lang:'en-US'}],speak:u=>{spoken.push(u.text);queueMicrotask(()=>u.onend());},cancel(){}}};
 vm.createContext(context);vm.runInContext(source,context);const call=async()=>{requests++;if(fail)throw Error('HTTP 429');return {audio:[{mime:'audio/wav',data:Buffer.from('test').toString('base64')}]};};
 const manual=new context.Playback(call);await manual.play('Reply',{});assert.deepEqual(urls,revoked);
 fail=true;await assert.rejects(()=>manual.play('Manual reply',{}),/429/);assert.equal(spoken.length,0);
 const auto=new context.Playback(call,{automatic:true,onNotice:x=>notices.push(x)});await auto.play('Completed reply',{});assert.deepEqual(spoken,['Completed reply']);const before=requests;await auto.play('Next reply',{});assert.equal(requests,before);assert.equal(spoken[1],'Next reply');assert(notices.length===2);
 let release;const pending=new context.Playback((m,p)=>p.endsWith('/cancel')?Promise.resolve({}):new Promise(r=>release=r),{automatic:true});const job=pending.play('Stopped reply',{});pending.cancel();release({audio:[]});await job;assert(!spoken.includes('Stopped reply'));
 console.log('Speech recovery: allowed blob playback, URL cleanup, sanitized errors, manual no fallback, automatic cooldown and stopped late response passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
