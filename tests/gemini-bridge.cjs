const assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
const {KeyStore,GeminiBridge,setup}=require('../desktop/gemini.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'gemini-test-'));const KEY='test-secret-not-a-real-key-123456';
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s.split('').reverse().join('')),decryptString:b=>b.toString().split('').reverse().join('')};
class FakeSocket{
 constructor(url){this.url=url;this.handlers={};this.readyState=1;this.bufferedAmount=0;this.sent=[];FakeSocket.last=this;setImmediate(()=>this.emit('open',{}));}
 addEventListener(name,fn){this.handlers[name]=fn;}
 emit(name,e){this.handlers[name]?.(e);}
 send(data){const message=JSON.parse(data);this.sent.push(message);if(message.setup)this.voiceOnly=!message.setup.tools; if(this.voiceOnly&&message.clientContent){const text=message.clientContent.turns[0].parts[0].text;setImmediate(()=>this.emit('message',{data:JSON.stringify({serverContent:{outputTranscription:{text},modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm',data:'AAAAAA=='}}]},turnComplete:true}})}));}if(message.setup)setImmediate(()=>this.emit('message',{data:JSON.stringify({setupComplete:{}})}));}
 close(){this.readyState=3;this.emit('close',{code:1000});}
}
(async()=>{try{
 const store=new KeyStore(root,safe);store.save({key:KEY,model:'gemini-3.1-flash-live-preview',remember:true});
 assert(!fs.readFileSync(store.file).includes(KEY));assert(!JSON.stringify(store.status()).includes(KEY));assert.equal(new KeyStore(root,safe).key,KEY);
 const noEncrypt=new KeyStore(path.join(root,'none'),{isEncryptionAvailable:()=>false});assert.throws(()=>noEncrypt.save({key:KEY,model:store.model,remember:true}));
 const events=[],requests=[];const request=async(method,p,body)=>{requests.push({p,body});if(p==='/live/start')return {id:'a'.repeat(24),observations:{workspace_root:{entries:[]}}};if(p.endsWith('/approval-context'))return {eligible:true,task_id:'pending',revision:2,input:'I approve',plan:{steps:[]}};if(p.endsWith('/tool'))return {task:{status:'completed'}};return {ended:true};};
 const bridge=new GeminiBridge({store,request,emit:e=>events.push(e),WebSocketImpl:FakeSocket,approval:async(key,c)=>({task_id:c.task_id,revision:c.revision,intent:'approve'})});await bridge.start();
 const ws=FakeSocket.last;assert.equal(ws.sent[0].setup.generationConfig.responseModalities[0],'AUDIO');assert(ws.sent[0].setup.tools.length);assert(!ws.sent[0].setup.tools[0].functionDeclarations.some(x=>x.name==='approve_plan'),'Direct Gemini session must not expose the approval loop');
 bridge.audio([0,0,255,127]);assert.equal(ws.sent.at(-1).realtimeInput.audio.mimeType,'audio/pcm;rate=16000');
 bridge.mute();const count=ws.sent.length;bridge.audio([0,0]);assert.equal(ws.sent.length,count);bridge.unmute();bridge.audio([0,0]);assert.equal(ws.sent.length,count+1);
 ws.emit('message',{data:JSON.stringify({serverContent:{inputTranscription:{text:'I approve'}}})});
 ws.emit('message',{data:JSON.stringify({toolCall:{functionCalls:[{id:'call1',name:'approve_plan',args:{}}]}})});
 await new Promise(r=>setImmediate(r));await bridge.current.chain;
 assert(requests.findIndex(x=>x.p.endsWith('/input'))<requests.findIndex(x=>x.p.endsWith('/tool')));
 assert.equal(ws.sent.at(-1).toolResponse.functionResponses[0].id,'call1');
 ws.emit('message',{data:JSON.stringify({serverContent:{interrupted:true,modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:'AAAAAA=='}}]}}})});
 await new Promise(r=>setImmediate(r));assert(events.some(e=>e.type==='interrupted'));assert(!events.some(e=>e.type==='audio'),'Unvalidated streamed audio must be buffered');
 ws.emit('message',{data:JSON.stringify({serverContent:{outputTranscription:{text:'Hello there'},turnComplete:true}})});await new Promise(r=>setImmediate(r));assert(events.some(e=>e.type==='audio'),'Conversational audio is released at the finalized turn');
 // Unsupported claims are replaced once; speech uses a separate tool-free socket.
 bridge.current.input='Close the duplicate tab';bridge.current.inputTurn++;bridge.current.replyText='';events.length=0;
 const taskSent=ws.sent.length;
 await bridge.message(bridge.current,{data:JSON.stringify({serverContent:{outputTranscription:{text:'I closed the duplicate tab.'},modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm',data:'UNTRUSTED'}}]},turnComplete:true}})});
 assert(events.some(e=>e.type==='transcript'&&e.text.includes('haven’t verified')));
 assert(!events.some(e=>e.type==='audio'&&e.data==='UNTRUSTED'));
 assert.equal(ws.sent.length,taskSent,'Speech instructions must never enter task history');
 assert(!FakeSocket.last.sent[0].setup.tools,'Receipt voice has no action tools');
 bridge.current.inputTurn++;bridge.current.actionReceipt={message:'The tab remains open.',verified:false};bridge.current.replyText='';events.length=0;
 await bridge.message(bridge.current,{data:JSON.stringify({serverContent:{turnComplete:true}})});
 assert(events.some(e=>e.type==='audio'));assert.equal(events.filter(e=>e.type==='transcript'&&e.role==='assistant').length,1);
 const countFinal=events.length;await bridge.message(bridge.current,{data:JSON.stringify({serverContent:{turnComplete:true}})});assert.equal(events.length,countFinal,'Duplicate completion packet must not duplicate the receipt');
 let release;const held=new Promise(r=>release=r);bridge.current.chain=held;
 const before=requests.filter(x=>x.p.endsWith('/input')).length;
 ws.emit('message',{data:JSON.stringify({serverContent:{inputTranscription:{text:'Yes please'}}})});
 await bridge.current.inputChain;
 assert.equal(requests.filter(x=>x.p.endsWith('/input')).length,before+1,'Voice input must bypass blocked action queue');release();
 await bridge.stop();assert.equal(bridge.current,null);assert(requests.some(x=>x.p.endsWith('/end')));assert(!JSON.stringify(events).includes(KEY));
 await bridge.start();FakeSocket.last.emit('error',{message:KEY});await new Promise(r=>setImmediate(r));assert(!JSON.stringify(events).includes(KEY));
 store.clear();assert(!store.status().configured&&!fs.existsSync(store.file));
 console.log('Gemini protocol, input-before-approval ordering, key storage/redaction, interruption and cleanup checks passed.');
}finally{fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
