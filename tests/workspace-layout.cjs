const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),esbuild=require('esbuild'),{JSDOM}=require('jsdom');
const file=path.resolve('tests/.workspace-layout.cjs');
(async()=>{
 await esbuild.build({entryPoints:['ui/app.jsx'],bundle:true,platform:'node',external:['react','react-dom','react-dom/client'],outfile:file});
 const dom=new JSDOM('<div id="root"></div>',{url:'https://layout.invalid'});Object.assign(global,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,IS_REACT_ACT_ENVIRONMENT:true,speechSynthesis:{cancel(){},speak(){}}});Object.defineProperty(global,'navigator',{value:dom.window.navigator,configurable:true});
 require('../evaluation/workspace-layout-fixture.cjs').installFixture();const {act}=require('react'),nav=name=>[...document.querySelectorAll('.app-navigation button')].find(b=>b.textContent.endsWith(name)),button=name=>[...document.querySelectorAll('button')].find(b=>b.textContent===name);
 try{
  await act(async()=>require(file));assert(!nav('Text chat'),'One conversation navigation entry only');assert.equal(document.querySelectorAll('.modern-chat-composer').length,1);assert(document.querySelector('[aria-label="Start voice call"]'));assert(!window.__layoutCalls.some(c=>c.route==='/chats')); 
  await act(async()=>nav('Documentation').click());assert(document.querySelector('.docs-page[role=region]'));assert(!document.querySelector('[aria-modal=true].docs-page'));
  for(const name of ['Practice','Knowledge & Skills','Memory','Files & PC','Browser','Tasks','Settings','Diagnostics','Assistant']){
   await act(async()=>nav('Documentation').click());await act(async()=>nav(name).click());assert(!document.querySelector('.docs-page'),'Documentation must unmount on '+name);assert.equal(document.querySelector('main').dataset.panel,name);assert(nav(name).getAttribute('aria-current')==='page');
  }
  await act(async()=>nav('Assistant').click());const log=document.querySelector('[role=log]');assert(log);assert(log.parentElement.classList.contains('text-chat-stage'));assert(document.querySelector('.text-chat-inspector').hidden);assert(!document.querySelector('.text-chat-stage').classList.contains('has-inspector'));
  await act(async()=>button('Conversation tools').click());assert(!document.querySelector('.text-chat-inspector').hidden);assert(document.querySelector('.text-chat-inspector [aria-label="Text provider"]'));assert(document.querySelector('.text-chat-inspector [aria-label="Reply tone"]'));assert.equal(document.querySelector('[role=log]'),log,'opening tools must preserve the log node');
  await act(async()=>document.querySelector('[aria-label="Close conversation panel"]').click());assert(document.querySelector('.text-chat-inspector').hidden);
  await act(async()=>document.querySelector('[aria-label="Record voice note"]').click());assert(document.querySelector('[aria-label="Voice recording input"]'));assert.equal(document.querySelector('[role=log]'),log);assert(document.querySelector('.text-chat-inspector').hidden);assert(!document.querySelector('.text-chat-stage').classList.contains('has-inspector'));await act(async()=>document.querySelector('[aria-label="Cancel voice note"]').click());assert(!document.querySelector('[aria-label="Voice recording input"]'));
  assert(!window.__layoutCalls.some(c=>['/plan','/execute','/voice','/text-chat/turn'].includes(c.route)));
  console.log('Workspace UI: Documentation leaves every selected tab; inline accessible documentation, default collapsed tools, stable message/composer structure, model controls and disposable voice panel passed. JSDOM only; viewport geometry requires a browser/Electron check.');
 }finally{dom.window.close();fs.rmSync(file,{force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
