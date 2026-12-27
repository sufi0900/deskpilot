const assert=require('node:assert/strict'),{receiptVoice}=require('../desktop/receipt-voice.cjs');
class Socket{
 constructor(){this.handlers={};this.sent=[];Socket.last=this;queueMicrotask(()=>this.handlers.open?.());}
 addEventListener(k,fn){this.handlers[k]=fn;}
 send(raw){const m=JSON.parse(raw);this.sent.push(m);if(m.setup)queueMicrotask(()=>this.handlers.message?.({data:JSON.stringify({setupComplete:{}})}));else if(m.clientContent&&!Socket.hold){const text=Socket.mismatch?'I changed it all.':m.clientContent.turns[0].parts[0].text;queueMicrotask(()=>this.handlers.message?.({data:JSON.stringify({serverContent:{outputTranscription:{text},modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm',data:'AAAAAA=='}}]},turnComplete:true}})}));}}
 close(){this.closed=true;this.handlers.close?.();}
}
(async()=>{
 const settings={WebSocketImpl:Socket,key:'test-key',model:'test-live',text:'The selected tab is closed.'};
 const result=await receiptVoice(settings);assert.deepEqual(result,['AAAAAA==']);assert(!Socket.last.sent[0].setup.tools);assert(Socket.last.closed);
 Socket.mismatch=true;await assert.rejects(()=>receiptVoice(settings),/did not match/);Socket.mismatch=false;
 Socket.hold=true;let cancel;const pending=receiptVoice({...settings,onCancel:fn=>cancel=fn});await new Promise(r=>setImmediate(r));cancel();await assert.rejects(()=>pending,/cancelled/);assert(Socket.last.closed);
 console.log('Receipt voice: separate tool-free transport, exact transcript check, mismatch suppression and cancellation passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
