const assert=require('node:assert/strict');const {GeminiBridge,setup}=require('../desktop/gemini.cjs');const {finalReceipt,receipt}=require('../desktop/action-receipts.cjs');
const {receiptVoice}=require('../desktop/receipt-voice.cjs');
(async()=>{
 for(const [input,reply] of [['Can you open a browser?','Yes, I can help open a browser when you ask me to.'],['Can you help with Windows files?','Yes, I can help with permitted file tasks.'],['Would you be able to rename documents?','Yes, I can help rename documents.'],['Could you open Gmail now?','Which account should I use?']])assert.equal(finalReceipt({input,replyText:reply}),null);
 assert(finalReceipt({input:'Hello',replyText:'I opened your browser.'}).includes('haven’t verified'));
 assert(finalReceipt({input:'Open Gmail now',replyText:'Done.'}).includes('haven’t verified'));
 assert.equal(receipt('navigate_browser',{status:'decision_required',errorCode:'TURN_INTENT_REQUIRED'}),null);
 assert.equal(receipt('classify_owner_turn',{status:'classified'}),null);
 const events=[],b=new GeminiBridge({store:{},request:async()=>({}),emit:e=>events.push(e)}),c={ready:true,closed:false,hybrid:false,inputTurn:4,inputDone:true,phase:'Awaiting next owner input',ws:{readyState:1,send(){},close(){}}};b.current=c;
 const original=global.setTimeout;let callback;
 try{global.setTimeout=(fn,ms)=>{assert.equal(ms,30000);callback=fn;return 123;};b.armInputWatchdog(c);}finally{global.setTimeout=original;}
 callback();assert.equal(b.current,c);assert(!c.closed);assert(events.some(e=>e.type==='inputRecovery'&&e.code==='NO_NEW_TRANSCRIPT'));assert(!events.some(e=>e.type==='error'));
 try{global.setTimeout=(fn)=>{callback=fn;return 124;};b.armInputWatchdog(c);}finally{global.setTimeout=original;}
 c.inputTurn++;callback();assert.equal(b.current,c);assert.equal(events.filter(e=>e.type==='inputRecovery').length,1);
 c.inputDone=false;c.input='';try{global.setTimeout=fn=>{callback=fn;return 125;};b.armInputWatchdog(c);}finally{global.setTimeout=original;}callback();assert.equal(b.current,c);assert.equal(events.filter(e=>e.type==='inputRecovery').length,2);
 const prompt=setup('fixture',{}).setup.systemInstruction.parts[0].text;assert(prompt.includes('classify_owner_turn'));
 // Voice instructions carry the selected language while exact transcript verification remains enforced.
 class Socket{constructor(){this.events={};queueMicrotask(()=>this.events.open?.());}addEventListener(n,f){this.events[n]=f;}close(){}send(raw){const m=JSON.parse(raw);if(m.setup){assert(m.setup.systemInstruction.parts[0].text.includes('Pakistani Urdu'));queueMicrotask(()=>this.events.message({data:JSON.stringify({setupComplete:{}})}));}else queueMicrotask(()=>this.events.message({data:JSON.stringify({serverContent:{outputTranscription:{text:'Test reply'},modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm',data:'AAAAAA=='}}]},turnComplete:true}})}));}}
 assert((await receiptVoice({WebSocketImpl:Socket,key:'fixture',model:'fixture',language:'Pakistani Urdu',text:'Test reply'})).length);
 console.log('Capability answers, zero-operation claim guard, shared decision protocol, stale/completed-turn watchdog and selected voice language checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
