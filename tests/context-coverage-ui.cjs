const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),esbuild=require('esbuild'),{JSDOM}=require('jsdom');
const file=path.resolve('tests/.context-coverage-ui.cjs');esbuild.buildSync({entryPoints:['ui/TextConversation.jsx'],bundle:true,platform:'node',external:['react','react-dom'],outfile:file});
const dom=new JSDOM('<div id="root"></div>',{url:'https://app.invalid'});Object.assign(global,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client'),{default:Component,errorText}=require(file);
(async()=>{const root=createRoot(document.getElementById('root'));
 try{
  const call=async(method,p)=>{assert.equal(method,'GET');if(p==='/text-chat/models')return {ollama:[],auto:[{id:'auto',label:'Auto'}],status:{}};assert.equal(p,'/text-chat/state');return {active:'chat',chats:[{id:'chat',title:'Synthetic'}],messages:[],context_coverage:{omitted_messages:1,available_messages:2,selected_history_characters:15999,omitted_user_messages:0,protected_user_message_retained:true,provider_admission:{requested_context_tokens:4096}}};};
  await act(async()=>root.render(React.createElement(Component,{call})));
  assert(document.body.textContent.includes('15999 earlier-message characters'));assert(document.body.textContent.includes('most recent earlier user message was included intact'));assert(document.body.textContent.includes('enforcement is not verified'));assert(document.body.textContent.includes('1 of 2 available earlier messages'));assert(document.body.textContent.includes('not token admission'));
  const message=errorText('OLLAMA_CONTEXT_OVERFLOW',null,'ollama','fixture');assert(message.includes('No completed answer was saved'));assert(message.includes('submitted message remains'));assert(!message.includes('not installed'));
  console.log('Context UI: truthful selected-source, omission and unverified-enforcement details, plus actionable overflow wording passed.');
 }finally{await act(async()=>root.unmount());dom.window.close();fs.rmSync(file,{force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
