// Real React call hook + real caption scheduler, delayed fake recognizer/playback.
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),esbuild=require('esbuild'),{JSDOM}=require('jsdom');
const file=path.resolve('tests/.call-smoothness.cjs');
const watchdog=setTimeout(()=>{console.error('Call smoothness fixture did not complete cleanup.');process.exit(1);},12000);
(async()=>{let root,dom;const originalPerformance=global.performance;try{
 await esbuild.build({entryPoints:['ui/TextConversation.jsx'],bundle:true,platform:'node',external:['react','react-dom'],outfile:file,plugins:[{name:'audio-fixture',setup(build){
  build.onLoad({filter:/local-voice-capture\.js$/},()=>({contents:`export async function checkLocalRecognition(){} export class LocalVoiceCapture{constructor(o){globalThis.__capture=this;this.o=o;}start(){this.o.onState('Listening');return new Promise(r=>this.resolve=r);}cancel(){this.resolve?.({status:'cancelled'});}finish(){this.resolve({status:'recorded',blob:new Blob(['full original audio']),bytes:19});}}`,loader:'js'}));
  build.onLoad({filter:/speech-playback\.js$/},()=>({contents:`export class SpeechPlayback{static plainText(t){return t;}static deliveryText(t){return t;}play(t,s={},e={}){globalThis.__playback={text:t,events:e};return new Promise(r=>this.resolve=r);}cancel(){this.resolve?.({status:'cancelled'});}}`,loader:'js'}));
 }}]});
 dom=new JSDOM('<style>'+fs.readFileSync('ui/style.css','utf8')+'</style><div id="root"></div>',{url:'https://fixture.invalid'});
 Object.assign(global,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,IS_REACT_ACT_ENVIRONMENT:true});Object.defineProperty(global,'navigator',{value:dom.window.navigator,configurable:true});
 localStorage.setItem('pcva-unified-call-settings',JSON.stringify({input:'groq',output:{provider:'windows'}}));
 let lateFinal=false;let now=0;global.performance={now:()=>now};
 const React=require('react'),{act}=React,{createRoot}=require('react-dom/client'),Component=require(file).default;
 const id='a'.repeat(24),callId='b'.repeat(24),requests=[],pending=[],prefs={provider:'chatgpt',model:'fixed',tone:'friendly',webSearch:'off',archiveSearch:'auto'};
 const written='The final answer stays steady while it is spoken. '.repeat(15);let messages=[{role:'user',text:'Existing project: Monday, PKR 3000.'}];
 const call=async(method,p,b)=>{requests.push({p,b});if(p==='/text-chat/state')return{active:id,chats:[{id,title:'Existing'}],messages:[...messages],preferences:prefs};if(p==='/text-chat/models')return{ollama:[],chatgpt:[]};if(p==='/assistant-call/start')return{id:callId};if(p==='/voice'||p==='/speech-output/transcribe'){
  if(b.purpose==='preview'||lateFinal)return new Promise(resolve=>pending.push(resolve));
  assert.equal(Buffer.from(b.bytes).toString(),'full original audio');return{text:'The exact final instruction.',needs_repeat:false};
 }if(p.endsWith('/turn')){assert.equal(b.text,'The exact final instruction.');messages.push({role:'user',text:b.text},{role:'assistant',text:written,runtime_context:{modality:'voice_call'}});return{reply:written,spoken_reply:written};}return{};};
 root=createRoot(document.getElementById('root'));await act(async()=>root.render(React.createElement(Component,{call})));
 await act(async()=>document.querySelector('[aria-label="Start voice call"]').click());
 assert(!document.body.textContent.includes('Finish speaking now'));const log=document.querySelector('[role=log]'),dock=document.querySelector('.call-composer'),end=document.querySelector('[aria-label="End voice call"]');
 assert(end.classList.contains('call-end-button'));assert.equal(dom.window.getComputedStyle(dock).height,'86px');
 assert.equal(dom.window.getComputedStyle(end).backgroundColor,'rgb(217, 54, 72)');
 assert.equal(typeof global.__capture.o.onPCM,'function');
 const feed=(n,voice)=>{for(let i=0;i<n;i++){now+=100;global.__capture.o.onPCM(new Int16Array(1600).buffer,voice);}};
 await act(async()=>{feed(40,false);await new Promise(r=>setImmediate(r));});assert.equal(pending.length,0,'no silence ASR');
 await act(async()=>{feed(40,true);await new Promise(r=>setImmediate(r));});assert.equal(pending.length,1);await act(async()=>{pending.shift()({text:'Provisional instruction.'});await new Promise(r=>setImmediate(r));});assert(document.body.textContent.includes('Provisional instruction.'));
 await act(async()=>{feed(80,false);await new Promise(r=>setImmediate(r));});assert.equal(pending.length,0,'no ASR after speech stops');
 await act(async()=>{global.__capture.finish();await new Promise(r=>setImmediate(r));});
 assert.equal(requests.filter(r=>r.p.endsWith('/turn')).length,1);assert.equal(document.querySelector('[role=log]'),log);assert.equal(document.querySelector('.call-composer'),dock);assert.equal(dom.window.getComputedStyle(dock).height,'86px');
 const reveal=document.querySelector('.voice-reply-text');assert(reveal);assert(!document.querySelector('.voice-reply-layout'),'no hidden full-answer footprint or empty giant bubble');assert(!reveal.textContent.includes(written));
 await act(async()=>global.__playback.events.onProgress({text:written,characters:40,phase:'playing'}));assert.equal(document.querySelector('.voice-reply-text'),reveal);assert.equal(document.querySelector('.call-composer'),dock);assert(!reveal.textContent.includes(written));assert(/\s$/.test(reveal.textContent),'reveal advances through complete words');assert(!document.querySelector('.call-written-answer summary'));
 await act(async()=>end.click());assert(document.querySelector('[aria-label="Text message"]'));assert(!document.querySelector('.call-composer'));assert.equal(requests.filter(r=>r.p.endsWith('/turn')).length,1);
 // Ending a later call suppresses a pending caption without a final/model replay.
 await act(async()=>document.querySelector('[aria-label="Start voice call"]').click());lateFinal=true;await act(async()=>{global.__capture.finish();await new Promise(r=>setImmediate(r));});assert.equal(pending.length,1);
 await act(async()=>document.querySelector('[aria-label="End voice call"]').click());await act(async()=>{pending.shift()({text:'LATE CAPTION'});await new Promise(r=>setImmediate(r));});assert(!document.body.textContent.includes('LATE CAPTION'));assert.equal(requests.filter(r=>r.p.endsWith('/turn')).length,1);
 console.log('Call smoothness: speech-gated revisable drafts, no silence ASR, delayed final ASR, exact independent final input once, manual Finish control, fixed red dock, compact playback reveal without hidden answer space or duplicate disclosure and End/late-caption suppression passed. JSDOM/audio doubles; native pixel/CPU qualification pending.');
 }finally{global.performance=originalPerformance;if(root){const {act}=require('react');await act(async()=>root.unmount());}dom?.window.close();global.performance=originalPerformance;delete global.__capture;delete global.__playback;fs.rmSync(file,{force:true});clearTimeout(watchdog);}})().catch(e=>{console.error(e);process.exitCode=1;});
