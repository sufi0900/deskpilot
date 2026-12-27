'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {interpret,runFocused}=require('../desktop/conversation-core/focused-workflow.cjs');
const ctx={signal:new AbortController().signal};
test('named browser and desktop captures retain target identity',()=>{
 assert.deepEqual(interpret('try again take ss of my Pinterest tab opened in my browser'),{op:'capture',scope:'tab',target:'Pinterest'});
 assert.deepEqual(interpret('open build notes take ss and send me'),{op:'capture',scope:'window',target:'build notes'});
 assert.equal(interpret('what about screenshot'),null);
 assert.equal(interpret("don't take ss of my Pinterest tab"),null);
});
test('tab questions and selection keep the requested browser scope',()=>{
 assert.equal(interpret('what browser tabs are opened').op,'list');
 assert.equal(interpret('can u see chatgpt on the browser').op,'find');
 assert.deepEqual(interpret('yes switch to chatgpt whihc is already opened in my brwoser'),{op:'switch',scope:'tab',target:'chatgpt'});
});
test('missing capture file never earns a successful receipt',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'capture-test-'));
 try{const r=await runFocused({op:'capture',scope:'tab',target:'example'},{...ctx,captureDir:dir,desktop:async()=>({name:'example'})});
 assert.equal(r.ok,false);assert.equal(r.trace.at(-1).label,'verify PNG');}finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('writing, saving, verification and retry preserve the original draft',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'draft-test-'));
 try{
 const job=interpret('open the notepad and on a new blank notepad , write an articel about search intent and save the notepad on drive d');
 assert.equal(job.topic,'search intent');assert.equal(job.drive,'D');
 let drafts=0,opens=0;
 const env={...ctx,driveRoot:async()=>dir,draft:async()=>{drafts++;return 'Original article on search intent. '.repeat(8);},openDocument:async()=>{if(++opens===1)throw Error('Window unavailable');}};
 const first=await runFocused(job,env);assert.equal(first.ok,false);assert.equal(first.trace.at(-1).ok,false);
 const second=await runFocused(job,env);assert.equal(second.ok,true);assert.equal(drafts,1);assert.equal((await fs.readdir(dir)).length,1);
 assert.equal(await fs.readFile(job.file,'utf8'),job.content);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('official chat entry point keeps a failed capture and retry out of search and model narration',async()=>{
 const {ChatStore}=require('../desktop/chat-store.cjs'),{TextSession}=require('../desktop/conversation-core/text-session.cjs');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'turn-test-'));let calls=0;
 try{
 const store=new ChatStore(dir,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:x=>x.toString()},{archive:true});
 const session=new TextSession({store,nativeToolAgent:true,fetchImpl:async()=>{calls++;throw Error('unexpected model call');},searchImpl:async()=>{calls++;throw Error('unexpected search');}});
 for(const text of ['take ss of my nonexistent-7295 tab opened in my browser','its not saved','try again']){
 const result=await session.route('POST','/text-chat/turn',{text,provider:'ollama',model:'qwen3.5:9b'});
 assert.equal(result.executed,false);assert.equal(result.receipt.status,'failed');assert.deepEqual(result.sources,[]);
 }
 assert.equal(calls,0);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('concurrent explicit desktop requests wait and run in order',async()=>{
 const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
 const session=Object.create(TextSession.prototype);session.current={};session.nativeToolAgent=true;session.store={list:()=>({active:'a'})};
 const seen=[];let inFlight=0;
 session.send=async body=>{session.current={};assert.equal(inFlight++,0);seen.push(body.text);await new Promise(r=>setImmediate(r));inFlight--;session.current=null;return {status:'replied'};};
 const requests=['take ss of my one tab','take ss of my two tab'];
 const pending=requests.map(text=>session.submitTurn({text}));
 assert.equal(seen.length,0);session.current=null;session.drainDesktopQueue();await Promise.all(pending);assert.deepEqual(seen,requests);
});
