const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),os=require('os'),{EventEmitter}=require('events');
const {PiperOutput,VOICES}=require('../desktop/piper-output.cjs'),{SpeechOutput}=require('../desktop/speech-output.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'piper-test-'));fs.mkdirSync(path.join(root,'.piper-venv/bin'),{recursive:true});fs.mkdirSync(path.join(root,'.piper-venv/Scripts'),{recursive:true});for(const p of ['bin/python','Scripts/python.exe'])fs.writeFileSync(path.join(root,'.piper-venv',p),'');fs.mkdirSync(path.join(root,'models/piper'),{recursive:true});
for(const id of Object.keys(VOICES))for(const ext of ['.onnx','.onnx.json'])fs.writeFileSync(path.join(root,'models/piper',id+ext),'fixture');
let mode='ok',calls=[],payloads=[],killed=0;
function spawn(file,args,opts){calls.push({file,args,opts});const c=new EventEmitter();c.stdout=new EventEmitter();c.stderr=new EventEmitter();c.stdin=new EventEmitter();c.stdin.write=text=>{payloads.push(JSON.parse(text));if(mode==='wait')return;queueMicrotask(()=>{const wav=Buffer.alloc(48);wav.write('RIFF');wav.write('WAVE',8);const request=payloads.at(-1);const line=JSON.stringify(request.kind==='warm'?{id:request.id,ready:true}:{id:request.id,audio:wav.toString('base64')})+'\n';c.stdout.emit('data',mode==='bad'?Buffer.from('invalid\n'):Buffer.from(line));});};c.kill=()=>{killed++;queueMicrotask(()=>c.emit('close',null,'SIGTERM'));};return c;}
(async()=>{try{
 const piper=new PiperOutput({root,dataRoot:root,spawnImpl:spawn,timeoutMs:40});const output=new SpeechOutput({groq:{},gemini:{},piper,fetchImpl:()=>{throw Error('Unexpected cloud call');}});
 await piper.warm({model:'piper-onnx',voice:'en_US-lessac-medium',language:'English'});
 for(const [voice,v] of Object.entries(VOICES)){const r=await output.synthesize({provider:'piper',model:'piper-onnx',voice,language:v.language,text:'Owner text',speed:1.25});assert.equal(r.audio[0].mime,'audio/wav');}
 assert.equal(calls.length,3);assert(calls.every(c=>!c.opts.shell&&c.args[0]==='-I'));assert.equal(payloads[1].speed,1.25);assert(!calls[0].args.includes('Owner text'));
 await assert.rejects(()=>output.synthesize({provider:'piper',model:'piper-onnx',voice:'../evil',language:'English',text:'x'}),/CONFIGURATION/);
 await assert.rejects(()=>output.synthesize({provider:'piper',model:'piper-onnx',voice:'ur_PK-fasih-medium',language:'English',text:'x'}),/CONFIGURATION/);
 mode='bad';await assert.rejects(()=>piper.synthesize({model:'piper-onnx',voice:'en_US-lessac-medium',language:'English',text:'x'}),/PIPER_AUDIO/);
 mode='wait';const cancelled=piper.synthesize({model:'piper-onnx',voice:'en_US-lessac-medium',language:'English',text:'x'});piper.cancel();await assert.rejects(()=>cancelled,/CANCELLED/);
 await assert.rejects(()=>piper.synthesize({model:'piper-onnx',voice:'en_US-lessac-medium',language:'English',text:'x'}),/TIMEOUT/);assert(killed>=2);
 fs.unlinkSync(path.join(root,'models/piper/en_US-lessac-medium.onnx'));assert.equal(piper.status().voices.find(v=>v.language==='English').available,false);
 console.log('Piper: three-language routing, no cloud, fixed process, bounded audio, invalid config, cancellation, timeout and missing model checks passed.');
 }finally{fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
