const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),esbuild=require('esbuild');
const {JSDOM}=require('jsdom'),{ChatStore}=require('../desktop/chat-store.cjs');
const dom=new JSDOM('<div id="root"></div>',{url:'https://fixture.invalid'});global.window=dom.window;global.document=dom.window.document;Object.defineProperty(global,'navigator',{value:dom.window.navigator,configurable:true});global.IS_REACT_ACT_ENVIRONMENT=true;global.speechSynthesis={cancel(){}};
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'chat-ui-')),compiled=path.resolve('tests/chat-ui-compiled.cjs');
const store=new ChatStore(dir,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()});
const call=async(m,p,b)=>{if(p==='/chats')return store.list();if(p==='/chats/create')return store.create();if(p==='/chats/activate')return store.activate(b.id);if(p==='/chats/rename')return store.rename(b.id,b.title);if(p==='/chats/share')return store.addNote(b.text);if(p==='/chat-history')return m==='GET'?store.history(b.chat_id):store.write(b.chat_id,b.messages);throw Error(p);};
esbuild.buildSync({stdin:{contents:"export {default as ChatWorkspace} from './ui/ChatWorkspace.jsx';export {useChatHistory} from './ui/useChatHistory.js';",resolveDir:process.cwd(),loader:'jsx'},bundle:true,platform:'node',format:'cjs',outfile:compiled,external:['react','react-dom']});
// Real workspace renders the real conversation child; its provider stays unconfigured.
window.agent={call:async(m,p,b)=>p==='/gemini/status'?{configured:false}:p==='/speech-settings'?{language:'auto'}:p==='/chat-history'?call(m,p,b):{}};
const {ChatWorkspace,useChatHistory}=require(compiled);const root=createRoot(document.getElementById('root'));
const button=text=>[...document.querySelectorAll('button')].find(x=>x.textContent===text);
let setHistory;
function Harness({id}){const h=useChatHistory(call,id);setHistory=h.setMessages;return React.createElement('div',null,h.historyLoaded?JSON.stringify(h.messages):'loading');}
(async()=>{try{
 const config={mode:'manual',input:'gemini',reasoning:'gemini',output:{provider:'live',language:'English'},reasoningModel:'fixture'};
 await act(async()=>root.render(React.createElement(ChatWorkspace,{call,ready:true,voiceReady:false,configuration:config,onActive(){},onTask(){},stopSignal:0})));
 assert(button('＋ New chat'));const original=store.list().active;
 await act(async()=>button('＋ New chat').click());const second=store.list().active;assert.notEqual(second,original);assert.equal(document.querySelector('[aria-label="Choose conversation"]').value,second);
 await act(async()=>root.render(React.createElement(Harness,{key:second,id:second})));
 await act(async()=>setHistory([{role:'user',text:'Only in second chat'}]));
 await act(async()=>root.render(React.createElement(Harness,{key:original,id:original})));
 assert(!document.body.textContent.includes('Only in second chat'));assert.equal(store.history(second).messages[0].text,'Only in second chat');
 console.log('Chat UI: new conversation selection, loaded history and explicit-ID unmount flush passed.');
}finally{await act(async()=>root.unmount());fs.rmSync(compiled,{force:true});fs.rmSync(dir,{recursive:true,force:true});dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
