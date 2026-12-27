const assert=require('assert/strict'),{GeminiBridge,setup}=require('../desktop/gemini.cjs');
assert(setup('x',{},{}).setup.tools[0].functionDeclarations.every(x=>x.name!=='screen_snapshot'));
const configured=setup('x',{}, {screen:true,language:'Pakistani Urdu'});assert(configured.setup.tools[0].functionDeclarations.some(x=>x.name==='screen_snapshot'));assert(configured.setup.systemInstruction.parts[0].text.includes('Spoken reply language: Pakistani Urdu'));
const ws={readyState:1,bufferedAmount:0,sent:[],send(s){this.sent.push(JSON.parse(s))},close(){}};
(async()=>{
 const bridge=new GeminiBridge({store:{screen:true,screenStream:true,key:'secret'},request:async()=>({}),emit:()=>{},captureScreen:async()=>({data:'JPEG',cursor:{x:1,y:2}})});
 const c={ready:true,closed:false,ws};bridge.current=c;await bridge.streamScreen(c);assert.equal(ws.sent[0].realtimeInput.video.mimeType,'image/jpeg');
 let finish;bridge.captureScreen=()=>new Promise(r=>finish=r);const pending=bridge.streamScreen(c);await bridge.stop();finish({data:'Late image'});await pending;assert.equal(ws.sent.length,1);
 console.log('Screen opt-in, language setup and capture-after-stop prevention passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
