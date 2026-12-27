const assert=require('node:assert/strict');
const {run}=require('../evaluation/gemini-answer-core.cjs');
const fixtures=require('../evaluation/fixtures/cloud-answer-cases.json').cases;
(async()=>{
 const calls=[],saved=[];let response={candidates:[{content:{parts:[{text:'Synthetic reply.'}]},finishReason:'STOP'}],modelVersion:'gemini-test-version',usageMetadata:{promptTokenCount:20,candidatesTokenCount:10}};
 const fake=async(url,o)=>{assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');assert.equal(o.headers['x-goog-api-key'],'PRIVATE_KEY');const b=JSON.parse(o.body);assert(!b.tools);calls.push(b);return {ok:true,status:200,json:async()=>response};};
 const r=await run({key:'PRIVATE_KEY',fetchImpl:fake,checkpoint:x=>saved.push(x)});assert.equal(r.status,'completed');assert.equal(calls.length,3);assert.equal(r.generation_requests,3);assert(r.rows.every(x=>x.result.reported_model==='gemini-test-version'&&x.semantic_grade===null&&x.first_text_ms===null));assert(!JSON.stringify(saved).includes('PRIVATE_KEY'));
 calls.forEach((b,i)=>{assert.equal(b.systemInstruction.parts[0].text,fixtures[i].messages[0].content);assert.equal(b.contents[0].parts[0].text,fixtures[i].messages[1].content);});
 const before=calls.length;const missing=await run({fetchImpl:fake});assert.equal(missing.error_code,'GEMINI_NOT_CONFIGURED');assert.equal(calls.length,before);
 response={candidates:[{content:{parts:[{text:'Partial'}]},finishReason:'MAX_TOKENS'}]};const incomplete=await run({key:'PRIVATE_KEY',fetchImpl:fake});assert.equal(incomplete.generation_requests,1);assert.equal(incomplete.error_code,'GEMINI_INCOMPLETE_RESPONSE');assert.equal(incomplete.rows[0].partial_reply,'Partial');
 const bad=await run({key:'PRIVATE_KEY',fetchImpl:async()=>({ok:false,status:429,json:async()=>({error:{code:429,status:'RESOURCE_EXHAUSTED',message:'Quota for PRIVATE_KEY https://secret.example owner@example.com'}})})});assert.equal(bad.generation_requests,1);assert.equal(bad.error_code,'GEMINI_HTTP_429');assert(!JSON.stringify(bad).includes('PRIVATE_KEY'));assert(!JSON.stringify(bad).includes('secret.example'));assert(!JSON.stringify(bad).includes('owner@example.com'));
 response={candidates:[{content:{parts:[{functionCall:{name:'tool'}}]},finishReason:'STOP'}]};const tool=await run({key:'PRIVATE_KEY',fetchImpl:fake});assert.equal(tool.error_code,'UNEXPECTED_TOOL_OUTPUT');
 const c=new AbortController();c.abort();let n=0;const cancelled=await run({key:'PRIVATE_KEY',signal:c.signal,fetchImpl:async()=>n++});assert.equal(cancelled.status,'cancelled');assert.equal(n,0);
 const invalid=await run({key:'PRIVATE_KEY',model:'gemini-3.1-flash-live-preview',fetchImpl:async()=>assert.fail()});assert.equal(invalid.error_code,'INVALID_GEMINI_TEXT_MODEL');
 console.log('Gemini exact fixture parity, fixed model/three-request cap, no key leakage, incomplete output, quota failure, unexpected tool rejection and cancellation passed; simulated provider.');
})().catch(e=>{console.error(e);process.exitCode=1;});
