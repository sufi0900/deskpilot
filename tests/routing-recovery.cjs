const assert=require('node:assert/strict');
const {setup,GeminiBridge}=require('../desktop/gemini.cjs');
const prompt=setup('gemini-3.1-flash-live-preview',{}).setup.systemInstruction.parts[0].text;
assert(prompt.includes('Never call assistant.start merely to repair Chrome'));
assert(!prompt.includes('Use the independent assistant browser for multi-step browser work'));
(async()=>{
 const events=[];const b=new GeminiBridge({store:{},request:async()=>({}),emit:e=>events.push(e)});
 const c={ready:true,closed:false,hybrid:false,input:'An actual unfinished request',toolsPending:1,ws:{readyState:1,send(){},close(){}}};b.current=c;
 await b.message(c,{data:JSON.stringify({serverContent:{turnComplete:true}})});
 assert(events.some(e=>e.type==='turnComplete'&&e.interim));assert(!events.some(e=>e.type==='turnComplete'&&!e.interim));
 // The tool has now returned; a pending tool must not be treated as stalled voice.
 c.toolsPending=0;const original=global.setTimeout;let timeout;
 global.setTimeout=(fn,ms)=>{assert.equal(ms,30000);timeout=fn;return 0;};b.armInputWatchdog(c);global.setTimeout=original;
 timeout();await new Promise(r=>setImmediate(r));assert.equal(b.current,null);assert(c.closed);assert(events.some(e=>e.type==='error'&&e.message.includes('Reconnect voice')));assert(events.some(e=>e.type==='notice'&&e.message.includes('No actions were replayed')));await b.stop();
 console.log('Personal-browser routing, pending-tool mic gate and visible stalled-turn cleanup passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
