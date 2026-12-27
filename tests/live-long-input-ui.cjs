const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),esbuild=require('esbuild'),{JSDOM}=require('jsdom');
const dom=new JSDOM('<div id="root"></div>',{url:'https://app.invalid'});Object.assign(global,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true});
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client');let root;const bundle='tests/.live-long-ui.cjs';
const button=t=>[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===t||b.textContent===t);const captures=[],calls=[];
global.__capture=options=>{let resolve;const c={mode:options.mode,start:()=>{options.onState?.('Listening');return new Promise(r=>resolve=r);},finishRecording(){resolve({status:'recorded',blob:new Blob(['fake']),bytes:4,capture_limit_reached:false});return true;},cancel(){this.cancelled=true;resolve?.({status:'cancelled'});}};captures.push(c);return c;};
(async()=>{try{
 await esbuild.build({entryPoints:['ui/ProviderConversation.jsx'],bundle:true,platform:'node',external:['react'],outfile:bundle,plugins:[{name:'mic-only',setup(b){b.onLoad({filter:/ProviderConversation\.jsx$/},a=>({loader:'jsx',contents:fs.readFileSync(a.path,'utf8').replace('new LocalVoiceCapture({...options,onLevel:()=>{}})','globalThis.__capture(options)')}));}}]});const Component=require(path.resolve(bundle)).default;
 const call=async(m,p,b)=>{calls.push({p,b});if(p==='/chatgpt/status')return{connected:true};if(p==='/chat-history')return{messages:[]};if(p==='/chatgpt/start')return{id:'one'};if(p==='/voice')return{text:'Detailed call instruction for Monday'};if(p.endsWith('/turn'))return{reply:'Confirmed spoken answer'};return{};};
 root=createRoot(document.getElementById('root'));await act(async()=>root.render(React.createElement(Component,{provider:'chatgpt',call,ready:true,voiceReady:true,chatId:'fixture',onActive(){},onTask(){},configuration:{input:'local',reasoningModel:'fixed',reviewTranscript:false,output:{provider:'piper'}}})));
 const voice=button('Start voice call');assert(voice,'Start voice button');await act(async()=>voice.click());
 assert(!button('Dictate long instruction'),'Voice call UI must not display a separate Dictate long instruction button');
 assert.equal(captures[0].mode,'call','Active voice call uses adaptive call capture mode supporting short and long instructions');
 assert(button('Finish speaking now'),'Active voice call exposes Finish speaking now while listening');
 await act(async()=>button('Finish speaking now').click());
 const turns=calls.filter(c=>c.p.endsWith('/turn'));assert.equal(turns.length,1);assert.equal(turns[0].b.text,'Detailed call instruction for Monday');assert.equal(turns[0].b.response_mode,'voice_call');
 console.log('Active voice UI: direct call mode (no Dictate long instruction button), Finish speaking now, and voice_call response_mode passed. JSDOM only.');
 }finally{if(root)await act(async()=>root.unmount());delete global.__capture;fs.rmSync(bundle,{force:true});dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
