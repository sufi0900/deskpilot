const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const env={};vm.createContext(env);vm.runInContext(fs.readFileSync('ui/local-voice-capture.js','utf8').replace(/export class (\w+)/g,'globalThis.$1=class $1').replace('export async function checkLocalRecognition','globalThis.checkLocalRecognition=async function checkLocalRecognition'),env);
const endpoint=new env.SpeechEndpoint(0,{manual:true,callMode:true,unlimited:true,preferNeural:true});
// Continuous false neural negatives must not finalize a protected whispered turn.
for(let now=500;now<30000;now+=500){endpoint.observeActivity({speech:false,endAt:now-500,observedAt:now,windowEndAt:now});assert.equal(endpoint.sample(.04,now),null);}
const mic=new env.LocalVoiceCapture({mode:'call'});mic.endRecording=reason=>reason;assert.equal(mic.finishRecording(),'manual_end');
const hook=fs.readFileSync('ui/useUnifiedCall.js','utf8');assert(hook.includes("configuration.callCompletion==='manual'?'manual':'quiet'"));assert(hook.includes('new SpeechDrafts'));assert(hook.includes('transcriptPreview:transcriptEvents')); assert(hook.includes("if(v==='Listening')setProgress(null)"));
console.log('Whisper protection: neural false negatives cannot end protected recording; explicit Finish and local transcript display lifecycle wired.');
