const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom'),esbuild=require('esbuild');
const file=path.join(__dirname,'.switcher-ui.cjs');
esbuild.buildSync({entryPoints:['ui/TextConversation.jsx'],bundle:true,platform:'node',external:['react'],outfile:file});
const dom=new JSDOM('<div id="root"></div>',{url:'https://app.invalid'});
Object.assign(global,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client');
const {default:TextConversation,errorText}=require(file);
(async()=>{
 const root=createRoot(document.getElementById('root'));let count=0,release;
 const models={ollama:[{id:'qwen3:4b',label:'Qwen'}],gemini:[{id:'gemini-2.5-flash',label:'Gemini'}],chatgpt:[],auto:[{id:'auto',label:'Auto'}]};
 const call=async(m,p)=>{if(p==='/text-chat/turn')return {status:'failed',error_code:'OLLAMA_OUTPUT_LIMIT',partial_reply:'Useful partial answer.',diagnostic:{finish_reason:'length',output_tokens:2048}};if(p==='/text-chat/models'){count++;if(count===2)return new Promise(r=>release=()=>r(models));return models;}return {active:'c1',chats:[{id:'c1',title:'Test'}],messages:[]};};
 try{
  await act(async()=>root.render(React.createElement(TextConversation,{call})));
  const provider=document.querySelector('[aria-label="Text provider"]');
  await act(async()=>{provider.value='ollama';provider.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});
  await act(async()=>{provider.value='gemini';provider.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});
  assert.equal(document.querySelector('[aria-label="Text model"]').value,'gemini-2.5-flash');
  await act(async()=>release());
  assert.equal(document.querySelector('[aria-label="Text model"]').value,'gemini-2.5-flash');
  assert(errorText('GEMINI_CONNECTION_FAILED',{},'gemini','fixture',{errors:[{code:'ENOTFOUND'}]}).includes('ENOTFOUND'));
  assert(!errorText('GEMINI_HTTP_429',{},'gemini','fixture').includes('try again shortly'));
  const ta=document.querySelector('textarea');
  await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype,'value').set.call(ta,'Explain this');ta.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});
  await act(async()=>document.querySelector('.send-btn').click());
  assert(document.querySelector('[role=log]').textContent.includes('Useful partial answer.'));
  assert(document.querySelector('[role=log]').textContent.includes('not completed'));
  assert(document.querySelector('.provider-failure-details').textContent.includes('output_tokens'));
  console.log('Switcher UI: delayed Ollama discovery cannot overwrite Gemini selection; safe network/quota messaging passed.');
 }finally{await act(async()=>root.unmount());dom.window.close();fs.rmSync(file,{force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
