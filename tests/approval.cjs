const assert=require('assert/strict'),{interpretApproval}=require('../desktop/approval.cjs');
(async()=>{
 const context={eligible:true,task_id:'x',revision:2,input:'Please carry on with that',request:'Send Hi',plan:{steps:[{tool:'assistant.click',target:'ref'}]}};
 for(const intent of ['approve','reject','unclear']){
  const r=await interpretApproval('secret',context,async(url,req)=>{assert.equal(req.headers['x-goog-api-key'],'secret');assert(!url.includes('secret'));const body=JSON.parse(req.body);assert.equal(body.generationConfig.thinkingConfig.thinkingBudget,0);assert.equal(body.generationConfig.maxOutputTokens,128);assert(body.contents[0].parts[0].text.includes(context.input));return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({intent})}]}}]})};});assert.equal(r.intent,intent);assert.equal(r.task_id,'x');
 }
 await assert.rejects(()=>interpretApproval('secret',{eligible:false}),/No new/);
 await assert.rejects(()=>interpretApproval('secret',context,async()=>({ok:false})),/unavailable/);
 await assert.rejects(()=>interpretApproval('secret',context,async()=>({ok:true,json:async()=>({})})),/unclear/);
 console.log('Contextual approval payload, response binding and fail-closed checks passed. Semantic accuracy requires owner testing.');
})().catch(e=>{console.error(e);process.exitCode=1});
