// A single local CPU worker caches one voice. Fixed command, bounded JSON-lines protocol.
const fs=require('fs'),path=require('path'),{spawn}=require('child_process');
const VOICES={'en_US-lessac-medium':{language:'English',label:'Lessac'},'ur_PK-fasih-medium':{language:'Pakistani Urdu',label:'Fasih'},'hi_IN-rohan-medium':{language:'Hindi',label:'Rohan'}};
class PiperOutput{
 constructor({root,dataRoot,spawnImpl=spawn,timeoutMs=90000,idleMs=120000}){Object.assign(this,{root,dataRoot,spawnImpl,timeoutMs,idleMs});this.worker=null;this.pending=null;this.sequence=0;this.fifoQueue=Promise.resolve();}
 paths(){let config={};try{config=JSON.parse(fs.readFileSync(path.join(this.dataRoot,'piper-settings.json'),'utf8'));}catch{}return {python:path.join(this.root,'.piper-venv',process.platform==='win32'?'Scripts/python.exe':'bin/python'),models:path.resolve(config.modelRoot||path.join(this.root,'models/piper'))};}
 status(){const p=this.paths(),runtime=fs.existsSync(p.python);const voices=Object.entries(VOICES).map(([id,v])=>({id,...v,available:runtime&&fs.existsSync(path.join(p.models,id+'.onnx'))&&fs.existsSync(path.join(p.models,id+'.onnx.json'))}));return {runtime,modelRoot:p.models,voices,warm:this.worker?.ready===true,note:'Files detected only; Test voice verifies generation and playback. Run Setup-Piper.ps1 if missing.'};}
 validate({voice,language,model,speed=1}){if(model!=='piper-onnx'||!VOICES[voice]||VOICES[voice].language!==language||!Number.isFinite(speed)||speed<.5||speed>2)throw Error('PIPER_CONFIGURATION: Select a matching language/voice and speed from 0.5 to 2.');if(!this.status().voices.find(v=>v.id===voice)?.available)throw Error('PIPER_NOT_READY: Run Setup-Piper.ps1 and refresh voices.');return path.join(this.paths().models,voice+'.onnx');}
 terminate(message='PIPER_CANCELLED: Local speech stopped.'){
  clearTimeout(this.idleTimer);const w=this.worker;this.worker=null;this.pending?.finish(Error(message));if(w)w.child.kill();
 }
 cancel(){if(this.pending)this.terminate();return {cancelled:true};}
 close(){this.terminate();}
 ensure(modelPath){
  if(this.worker?.modelPath===modelPath)return this.worker;
  this.terminate();const p=this.paths();const child=this.spawnImpl(p.python,['-I',path.join(this.root,'scripts/piper_worker.py'),'--serve'],{windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,PYTHONIOENCODING:'utf-8',OMP_NUM_THREADS:'2'}});
  const w=this.worker={child,modelPath,buffer:'',ready:false};
  child.stdout.on('data',b=>{if(this.worker!==w)return;w.buffer+=b.toString('utf8');if(w.buffer.length>18*1024*1024){this.terminate('PIPER_AUDIO_LIMIT: Local speech exceeded its limit.');return;}let index;while((index=w.buffer.indexOf('\n'))>=0){const line=w.buffer.slice(0,index);w.buffer=w.buffer.slice(index+1);try{const r=JSON.parse(line);if(!this.pending||r.id!==this.pending.id)throw Error();if(r.error){this.terminate('PIPER_GENERATION: Local speech failed.');return;}w.ready=true;this.pending.finish(null,r);}catch{this.terminate('PIPER_AUDIO: Invalid local worker response.');return;}}});
  child.stderr.on('data',()=>{});child.stdin.on('error',()=>{if(this.worker===w)this.terminate('PIPER_RUNTIME: Local speech connection failed.');});
  child.on('error',()=>{if(this.worker===w)this.terminate('PIPER_RUNTIME: Local speech runtime could not start.');});
  child.on('close',()=>{if(this.worker===w)this.terminate('PIPER_RUNTIME: Local speech worker ended.');});return w;
 }
 job(modelPath,request){
  clearTimeout(this.idleTimer);const w=this.ensure(modelPath);
  return new Promise((resolve,reject)=>{const id=++this.sequence;let settled=false;const timer=setTimeout(()=>this.terminate('PIPER_TIMEOUT: Local speech took too long. Your reply remains in chat.'),this.timeoutMs);
   const finish=(err,value)=>{if(settled)return;settled=true;clearTimeout(timer);if(this.pending?.id===id)this.pending=null;if(this.worker===w){this.idleTimer=setTimeout(()=>this.close(),this.idleMs);this.idleTimer.unref?.();}err?reject(err):resolve(value);};
   this.pending={id,kind:request.kind,finish};try{w.child.stdin.write(JSON.stringify({...request,id,model_path:modelPath})+'\n');}catch{this.terminate('PIPER_RUNTIME: Could not send local speech.');}
  });
 }
 async warm(settings){const modelPath=this.validate(settings);if(this.pending)return {warming:true};if(this.worker?.modelPath===modelPath&&this.worker.ready)return {ready:true};let warming;warming=this.job(modelPath,{kind:'warm'}).finally(()=>{if(this.warming===warming)this.warming=null;});this.warming=warming;return warming;}
 async synthesize(settings){const {text,voice,speed=1}=settings;if(typeof text!=='string'||!text.trim()||text.length>2000)throw Error('PIPER_INPUT: Speech needs 1–2000 characters.');const modelPath=this.validate(settings);
  if(this.pending?.kind==='warm')await this.warming;if(this.pending)this.terminate();
  const r=await this.job(modelPath,{kind:'speech',text,speed});const wav=Buffer.from(r.audio||'','base64');if(wav.length<44||wav.length>12*1024*1024||wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE'){this.terminate();throw Error('PIPER_AUDIO: Invalid local audio.');}return {provider:'piper',voice,audio:[{mime:'audio/wav',data:wav.toString('base64')}]};
 }
 enqueueSynthesize(settings){
  const run=()=>this.synthesize(settings);
  const next=this.fifoQueue.then(run,run);
  this.fifoQueue=next.catch(()=>{});
  return next;
 }
}
module.exports={PiperOutput,VOICES};
