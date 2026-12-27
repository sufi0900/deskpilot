const assert=require('node:assert/strict');const {nativeTurn}=require('../evaluation/native.cjs');const {Sandbox}=require('../evaluation/sandbox.cjs');
class Socket{
 constructor(){this.readyState=1;this.listeners={};setImmediate(()=>this.emit('open',{}));}
 addEventListener(n,f){(this.listeners[n]||=[]).push(f);}
 emit(n,e){for(const f of this.listeners[n]||[])f(e);}
 send(data){const m=JSON.parse(data);if(m.setup)setImmediate(()=>this.emit('message',{data:JSON.stringify({setupComplete:{}})}));if(m.clientContent)setImmediate(()=>this.emit('message',{data:JSON.stringify({serverContent:{outputTranscription:{text:'Hello! How can I help?'},turnComplete:true}})}));}
 close(){this.readyState=3;}
}
(async()=>{const previous=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='test-key-never-network';try{let requests=0;const box=new Sandbox({prompt:'Hello',category:'greeting'});const r=await nativeTurn({box,model:'gemini-3.1-flash-live-preview',timeoutMs:1000,consume:()=>requests++,WebSocketImpl:Socket});assert.equal(r.reply,'Hello! How can I help?');assert.equal(r.audioBytes,0);assert.equal(requests,2);assert.equal(box.calls.length,0);console.log('C1 native adapter fake-socket lifecycle and budget accounting checks passed');}finally{if(previous===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=previous;}})().catch(e=>{console.error(e);process.exitCode=1;});
