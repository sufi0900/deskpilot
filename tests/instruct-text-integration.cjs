const assert=require('node:assert/strict');
const {ollamaAdapter}=require('../desktop/conversation-core/adapters.cjs');
const model='qwen3:4b-instruct-2507-q4_K_M';
(async()=>{
 let body;const run=async data=>ollamaAdapter({ordinaryText:true,fetchImpl:async(_,o)=>{body=JSON.parse(o.body);return {ok:true,json:async()=>data};}}).complete({model,messages:[{role:'user',content:'Question'}],responseSchema:{type:'object'}});
 const d={model,done:true,done_reason:'stop',message:{content:'A useful answer.'}};
 assert.equal((await run(d)).output.reply,'A useful answer.');assert(!('format' in body));assert(!('think' in body));assert(!body.tools);assert.equal(body.options.temperature,0.7);assert.equal(body.options.num_ctx,8192);
 for(const [override,code] of [[{model:'wrong'},'MODEL_IDENTITY_MISMATCH'],[{done:false},'INCOMPLETE_PROVIDER_OUTPUT'],[{done_reason:'length'},'INCOMPLETE_PROVIDER_OUTPUT'],[{message:{content:'answer',tool_calls:[{}]}},'UNEXPECTED_TOOL_CALL'],[{message:{content:'answer',thinking:'private reasoning'}},'UNEXPECTED_REASONING_OUTPUT'],[{message:{content:'<think>private</think>Answer'}},'UNEXPECTED_REASONING_OUTPUT']])await assert.rejects(()=>run({...d,...override}),e=>e.code===code);
 console.log('Ordinary-text transport, identity and failure boundaries passed; simulated provider only.');
})().catch(e=>{console.error(e);process.exitCode=1;});
