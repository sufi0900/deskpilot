const assert=require('node:assert/strict');const {TranscriptRefiner,validateProposal}=require('../desktop/transcript-refiner.cjs');
const raw='Okay, I am working on a new project that will convert a normal manual card to an automatic remote control card. Do not change budget PKR 3000.';
const proposed=raw.replaceAll('card','car');assert(validateProposal(raw,proposed));assert(!validateProposal(raw,proposed.replace('3000','4000')));assert(!validateProposal(raw,proposed.replace('Do not','Do')));assert(!validateProposal('Open D:\\Projects\\notes.txt','Open C:\\Projects\\notes.txt'));assert(!validateProposal(raw,'Launch a different business and spend all the money.'));
(async()=>{
let input;const session={state:()=>({preferences:{provider:'chatgpt',model:'fixture'},messages:[]})};const refiner=new TranscriptRefiner({session,adapterFactory:()=>({complete:async body=>{input=body;return {output:{reply:JSON.stringify({text:proposed})}};}})});
const result=await refiner.refine({text:raw,request_id:'fixture-review'});assert.equal(result.status,'suggested');assert.equal(result.raw_text,raw);assert(result.review_required);assert(input.messages[0].content.includes('Do not answer'));assert(!('tools' in input));
const bad=new TranscriptRefiner({session,adapterFactory:()=>({complete:async()=>({output:{text:proposed.replace('3000','4000')}})})});assert.equal((await bad.refine({text:raw,request_id:'reject-review'})).status,'rejected');
const stalled=new TranscriptRefiner({session,timeoutMs:5,adapterFactory:()=>({complete:()=>new Promise(()=>{})})});assert.equal((await stalled.refine({text:raw,request_id:'timeout-review'})).status,'unavailable');assert.equal(stalled.pending.size,0);
console.log('Read-only wording pass: contextual proposal retained for review; number/path/negation/scope drift rejected; timeout retains original. Provider simulated, no real LLM accuracy claim.');
})().catch(e=>{console.error(e);process.exitCode=1;});
