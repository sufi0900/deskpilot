const assert=require('node:assert/strict');const {readOllamaStream}=require('../evaluation/ollama-stream.cjs');
const model='fixture';const enc=new TextEncoder();const stream=parts=>({body:(async function*(){for(const p of parts)yield enc.encode(p);})()});
(async()=>{
 const data=[{model,message:{content:'Hello '},done:false},{model,message:{content:'world'},done:false},{model,done:true,done_reason:'stop',eval_count:2}].map(JSON.stringify).join('\n');const saved=[];const r=await readOllamaStream(stream([data.slice(0,17),data.slice(17)]),{model,onPartial:x=>saved.push(x)});assert.equal(r.message.content,'Hello world');assert.equal(r.eval_count,2);assert.equal(saved.at(-1).done,true);
 const c=new AbortController(),partial=[];const broken={body:(async function*(){yield enc.encode(JSON.stringify({model,message:{content:'Evidence before timeout'},done:false})+'\n');c.abort(new DOMException('timeout','TimeoutError'));throw new DOMException('abort','AbortError');})()};await assert.rejects(()=>readOllamaStream(broken,{model,signal:c.signal,onPartial:x=>partial.push(x)}),e=>e.name==='TimeoutError');assert.equal(partial.at(-1).text,'Evidence before timeout');assert.equal(partial.at(-1).error_code,'OLLAMA_TIMEOUT');
 await assert.rejects(()=>readOllamaStream(stream(['{"model":"wrong","done":true}\n']),{model}),e=>e.code==='MODEL_IDENTITY_MISMATCH');
 await assert.rejects(()=>readOllamaStream(stream(['{"model":"fixture","done":false}\n']),{model}),e=>e.code==='OLLAMA_STREAM_INCOMPLETE');
 await assert.rejects(()=>readOllamaStream(stream(['invalid\n']),{model}),e=>e.code==='OLLAMA_STREAM_INVALID');
 console.log('Diagnostic stream split lines, no trailing newline, terminal identity, incomplete stream and partial timeout evidence passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
