const assert=require('node:assert/strict');
const {run,DIRECT_POLICY}=require('../evaluation/answer-quality-baseline.cjs');
const {TEACHING_ADDITION}=require('../evaluation/teaching-policy.cjs');
const {DEFAULT_MODEL}=require('../desktop/conversation-core/text-session.cjs');
(async()=>{
 const calls=[];const fake=async(url,o={})=>{assert(url.startsWith('http://127.0.0.1:11434/'));const b=o.body?JSON.parse(o.body):null;let d;if(url.endsWith('/version'))d={version:'fixture'};else if(url.endsWith('/tags'))d={models:[{name:DEFAULT_MODEL,digest:'a'.repeat(64)}]};else if(url.endsWith('/show'))d={template:'fixture'};else if(url.endsWith('/generate'))d={model:DEFAULT_MODEL,done:true};else{assert(url.endsWith('/chat'));assert(!b.tools&&!b.format);calls.push(b);d={model:DEFAULT_MODEL,done:true,done_reason:'stop',message:{content:'Synthetic reply only.'}};}return {ok:true,status:200,json:async()=>d};};
 const r=await run({teaching:true,fetchImpl:fake});assert.equal(r.status,'completed');assert.equal(r.experiment,'teaching-policy');assert.equal(r.plan.reply_requests_max,6);assert.equal(calls.length,6);assert.equal(r.preloads.length,1);
 assert.deepEqual(r.rows.map(x=>x.condition),['reference_baseline','reference_teaching','reference_teaching','reference_baseline','reference_baseline','reference_teaching']);
 for(let i=0;i<6;i+=2){const a=calls[i],b=calls[i+1];assert.deepEqual(a.options,b.options);assert.equal(a.model,b.model);assert.deepEqual(a.messages.slice(1),b.messages.slice(1));assert.equal(a.messages.length,2);assert.deepEqual(r.rows[i].reference_fixture,r.rows[i+1].reference_fixture);assert.equal(r.rows[i].reference_sha256,r.rows[i+1].reference_sha256);assert.notEqual(r.rows[i].policy_sha256,r.rows[i+1].policy_sha256);}
 for(let i=0;i<6;i++){assert.equal(calls[i].messages[0].content,DIRECT_POLICY+(r.rows[i].condition==='reference_teaching'?TEACHING_ADDITION:''));assert.equal(r.rows[i].semantic_grade,null);assert.equal(r.rows[i].result.executed,false);}
 assert(!/MCP|API|index|hosting|domain|restaurant/.test(TEACHING_ADDITION));
 const c=new AbortController();c.abort();const cancelled=await run({teaching:true,signal:c.signal,fetchImpl:()=>assert.fail('No request on cancellation')});assert.equal(cancelled.status,'cancelled');
 const timeout=await run({teaching:true,fetchImpl:async(url,o)=>{if(url.endsWith('/chat'))throw new DOMException('timeout','TimeoutError');return fake(url,o);}});assert.equal(timeout.rows.length,1);assert.equal(timeout.status,'partial');
 await assert.rejects(run({teaching:true,grounding:true,fetchImpl:fake}),/one experiment/);
 console.log('Teaching experiment: six requests/three topics, identical paired evidence and settings, only system-policy difference, alternating order, no automatic grades and fail-stop/cancel passed; simulated provider.');
})().catch(e=>{console.error(e);process.exitCode=1;});
