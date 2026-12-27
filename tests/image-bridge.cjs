const assert=require('assert/strict'),{GeminiBridge}=require('../desktop/gemini.cjs');
const ws={readyState:1,bufferedAmount:0,sent:[],send(s){this.sent.push(JSON.parse(s))}};
(async()=>{
 let fail=false;const bridge=new GeminiBridge({store:{key:'private-key'},request:async()=>({task:{log:[{status:'completed',tool:'image.inspect',output:{image_path:'C:\\picture.png'}}]}}),emit:()=>{},captureImage:async p=>{assert.equal(p,'C:\\picture.png');if(fail)throw Error('decode failed');return {data:'IMAGE'}}});
 const c={id:'session',closed:false,ready:true,ws,seen:new Set(),cancelled:new Set(),chain:Promise.resolve()};bridge.current=c;
 await bridge.message(c,{data:JSON.stringify({toolCall:{functionCalls:[{id:'a',name:'propose_plan',args:{}}]}})});await c.chain;
 assert.equal(ws.sent[0].realtimeInput.video.data,'IMAGE');assert.equal(ws.sent[1].toolResponse.functionResponses[0].response.result.task.log[0].output.image_sent,true);
 fail=true;await bridge.message(c,{data:JSON.stringify({toolCall:{functionCalls:[{id:'b',name:'propose_plan',args:{}}]}})});await c.chain;
 assert(ws.sent.at(-1).toolResponse.functionResponses[0].response.result.task.log[0].output.note.includes('No image was provided'));assert(!c.closed);
 await bridge.stop();
 console.log('Image transport before tool response and decode-failure honesty checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
