const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM}=require('jsdom'),esbuild=require('esbuild');
const file=path.join(__dirname,'.preferences-ui.cjs');esbuild.buildSync({entryPoints:['ui/TextConversation.jsx'],bundle:true,platform:'node',external:['react'],outfile:file});
const dom=new JSDOM('<div id="root"></div>',{url:'https://app.invalid'});Object.assign(global,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client'),Component=require(file).default;
(async()=>{
 let active='a';const settings={a:{provider:'gemini',model:'gemini-fixture',tone:'friendly',webSearch:'off',archiveSearch:'off'},b:{provider:'chatgpt',model:'gpt-fixture',tone:'professional',webSearch:'on'}};
 const state=()=>({active,chats:[{id:'a',title:'Gemini chat'},{id:'b',title:'GPT chat'}],messages:[],preferences:settings[active]});
 const call=async(m,p,b)=>{if(p==='/text-chat/models')return {ollama:[],gemini:[],chatgpt:[]};if(p==='/text-chat/activate')active=b.id;return state();};
 const root=createRoot(document.getElementById('root'));
 try{
  await act(async()=>root.render(React.createElement(Component,{call})));
  const provider=()=>document.querySelector('[aria-label="Text provider"]').value,model=()=>document.querySelector('[aria-label="Text model"]').value;
  assert.equal(provider(),'gemini');assert.equal(model(),'gemini-fixture');assert.equal(document.querySelector('[aria-label="Reply tone"]').value,'friendly');assert(document.querySelector('[aria-label="Older history lookup"]').textContent.includes('Off'));
  const select=document.querySelector('[aria-label="Text conversation"]');
  await act(async()=>{select.value='b';select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});
  assert.equal(provider(),'chatgpt');assert.equal(model(),'gpt-fixture');assert(document.querySelector('[aria-label="Older history lookup"]').textContent.includes('Auto'));
  await act(async()=>{select.value='a';select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});
  assert.equal(provider(),'gemini');assert.equal(model(),'gemini-fixture');assert.equal(document.querySelector('[aria-label="Reply tone"]').value,'friendly');assert(document.querySelector('[aria-label="Older history lookup"]').textContent.includes('Off'));
  console.log('Conversation navigation restores saved provider, exact model and tone rather than another chat selection.');
 }finally{await act(async()=>root.unmount());dom.window.close();fs.rmSync(file,{force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
