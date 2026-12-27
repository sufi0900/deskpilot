const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
let voices=[],listener,timer,spoken=0,errors=[],states=[];
const sandbox={performance:{now:()=>100},setTimeout:f=>{timer=f;return 1;},clearTimeout(){timer=null;},clearInterval(){},speechSynthesis:{getVoices:()=>voices,addEventListener:(n,f)=>listener=f,removeEventListener:()=>listener=null,speak:u=>{spoken++;u.onstart();u.onend();},cancel(){}},SpeechSynthesisUtterance:class{},console};sandbox.globalThis=sandbox;vm.createContext(sandbox);vm.runInContext(fs.readFileSync('ui/live-session.js','utf8').replace('export class LiveSession','globalThis.LiveSession = class LiveSession'),sandbox);
function session(){return new sandbox.LiveSession({onState:s=>states.push(s),onError:e=>errors.push(e),onLevel(){},call:async()=>({})});}
(async()=>{
 const a=session(),pending=a.speak('Hello');assert(listener);voices=[{localService:true,lang:'en-US'}];listener();await pending;assert.equal(spoken,1);assert.equal(errors.at(-1),'');assert.equal(listener,null);
 voices=[];const b=session(),waiting=b.speak('Never play');await b.end();await waiting;assert.equal(spoken,1);assert.equal(listener,null);assert.equal(states.at(-1),'Session ended');
 const c=session(),missing=c.speak('Hello');timer();await missing;assert(errors.at(-1).includes('No local English'));assert.equal(spoken,1);
 console.log('Delayed voice availability, wait cancellation and missing-voice fallback passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
