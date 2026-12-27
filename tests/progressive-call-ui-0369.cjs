const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),esbuild=require('esbuild'),{JSDOM}=require('jsdom');
const file=path.resolve('tests/.call369.cjs');let dom,root,capture,clock=0;const originalPerformance=global.performance;
global.__capture369=o=>{let done;capture={o,start(){o.onState('Listening');return new Promise(r=>done=r);},finishRecording(){o.onState('Finishing recording');done({status:'recorded',blob:new Blob(['FULL ORIGINAL AUDIO']),bytes:19});return true;},cancel(){done?.({status:'cancelled'});}};return capture;};
(async()=>{try{
 await esbuild.build({entryPoints:['ui/TextConversation.jsx'],bundle:true,platform:'node',external:['react','react-dom'],outfile:file,plugins:[{name:'mic',setup(b){b.onLoad({filter:/local-voice-capture\.js$/},()=>({contents:'export async function checkLocalRecognition(){} export class LocalVoiceCapture{constructor(o){return globalThis.__capture369(o)}}',loader:'js'}));b.onLoad({filter:/speech-playback\.js$/},()=>({contents:'export class SpeechPlayback{static plainText(t){return t}async play(t){globalThis.__spoken369.push(t);return {}}cancel(){}}',loader:'js'}));}}]});
 dom=new JSDOM('<div id="root"></div>',{url:'https://test.invalid'});Object.assign(global,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,IS_REACT_ACT_ENVIRONMENT:true,__spoken369:[]});Object.defineProperty(global,'navigator',{value:dom.window.navigator,configurable:true});global.performance={now:()=>clock};
 const React=require('react'),{act}=React,{createRoot}=require('react-dom/client'),Component=require(file).default;root=createRoot(document.getElementById('root'));let caseId=0;
 for(const input of ['groq','local']){
  const calls=[];let previews=0,resolvePreview,hold=false;const id='a'.repeat(24),callId='b'.repeat(24);let messages=[];
  const call=async(m,p,b)=>{calls.push({p,b});if(p==='/text-chat/state')return{active:id,chats:[{id,title:'Call regression'}],messages,preferences:{provider:'gemini',model:'fixed'}};if(p==='/text-chat/models')return{gemini:[],ollama:[]};if(p==='/assistant-call/start')return{id:callId};if(p==='/voice'||p==='/speech-output/transcribe'){
   if(b.purpose==='preview'){previews++;if(hold)return new Promise(r=>resolvePreview=r);return{text:previews===1?'I want a remote control card.':'I want a remote control car. It should drive itself.'};}
   assert.equal(Buffer.from(b.bytes).toString(),'FULL ORIGINAL AUDIO');return{text:'',candidate_text:'Okay, can you hear me or not?',needs_repeat:true,needs_review:true,recognition:{requires_retry:false},reason:'Some words had low recognition confidence.'};
  }if(p.endsWith('/turn')){messages=[{role:'user',text:b.text},{role:'assistant',text:'Yes, I can hear you.'}];return{reply:'Yes, I can hear you.'};}return {};};
  // Both old flags are deliberately true, matching an upgraded installation.
  localStorage.setItem('pcva-unified-call-settings',JSON.stringify({input,reviewTranscript:true,refineTranscript:true,output:{provider:'windows'}}));
  await act(async()=>root.render(React.createElement(Component,{key:++caseId,call,configuration:{input,reviewTranscript:true,refineTranscript:true},openToolsSignal:1})));
  assert(!document.querySelector('[aria-label="Review call transcripts"]'),'obsolete call-review control removed');
  await act(async()=>document.querySelector('[aria-label="Start voice call"]').click());assert.equal(typeof capture.o.onPCM,'function');assert(!calls.some(x=>x.p.endsWith('/turn')));
  const feed=n=>{for(let i=0;i<n;i++){clock+=100;capture.o.onPCM(new Int16Array(1600).buffer,true);}};
  await act(async()=>{feed(14);await new Promise(r=>setImmediate(r));});assert(document.querySelector('[aria-label="Live speech transcript"]').textContent.includes('remote control card.'));assert.equal(calls.filter(x=>x.p.endsWith('/turn')).length,0,'live words never send a partial request');
  await act(async()=>{feed(34);await new Promise(r=>setImmediate(r));});assert(document.querySelector('[aria-label="Live speech transcript"]').textContent.includes('remote control car. It should drive itself.'));assert(!document.querySelector('[aria-label="Live speech transcript"]').textContent.includes('card.'));
  hold=true;await act(async()=>{feed(34);await new Promise(r=>setImmediate(r));});assert.equal(typeof resolvePreview,'function');
  await act(async()=>capture.finishRecording());assert.equal(calls.filter(x=>x.p.endsWith('/turn')).length,1);assert.equal(calls.find(x=>x.p.endsWith('/turn')).b.text,'Okay, can you hear me or not?');assert(!document.querySelector('[aria-label="Review captured transcript"]'));assert(!calls.some(x=>x.p==='/speech/refine'),'old refinement flag cannot block calls');assert(global.__spoken369.includes('Yes, I can hear you.'));
  await act(async()=>resolvePreview({text:'LATE WRONG CAPTION'}));assert(!document.body.textContent.includes('LATE WRONG CAPTION'));assert.equal(calls.filter(x=>x.p.endsWith('/turn')).length,1,'late preview never resubmits');
  await act(async()=>document.querySelector('[aria-label="End voice call"]').click());
 }
 console.log('0.36.9 real React hook/UI: Local and Groq live corrections, old review/refine flags ignored, uncertain final auto-sent once, spoken reply, no partial turns, and late-preview suppression passed.');
 }finally{if(root)await require('react').act(async()=>root.unmount());global.performance=originalPerformance;dom?.window.close();delete global.__capture369;delete global.__spoken369;fs.rmSync(file,{force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
