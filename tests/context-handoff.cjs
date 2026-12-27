const assert=require('node:assert/strict');
const {textContext}=require('../desktop/conversation-core/text-context.cjs');
const {ConversationService}=require('../desktop/conversation-core/service.cjs');
(async()=>{
 const begin=String.raw`SOURCE D:\Reports\Client Alpha\draft.txt. `,end=String.raw` DESTINATION E:\Archive\Client Alpha\final.txt. Never overwrite. FINAL_PROOF_742`;
 const long=begin+' Detail.'.repeat(2100),exact=long.slice(0,15999-end.length)+end;
 assert.equal(exact.length,15999);
 const history=[{role:'user',text:exact},{role:'assistant',text:'Prior explanation. '.repeat(300)}];
 const c=textContext(history);assert.equal(c.messages.find(x=>x.role==='user').content,exact);assert.equal(c.metadata.protected_user_message_retained,true);assert(c.metadata.selected_history_characters<=22000);assert.equal(c.metadata.omitted_messages,1);assert.equal(c.earlierSummary,'');
 // An assistant must not evict the latest earlier user statement even after 12 assistant messages.
 const delayed=textContext([{role:'user',text:exact},...Array.from({length:20},()=>({role:'assistant',text:'Side reply'}))]);assert.equal(delayed.messages[0].content,exact);assert.equal(delayed.metadata.omitted_messages,20);assert(!delayed.earlierSummary.includes(exact));
 const corrected=textContext([{role:'user',text:'Call me Alex.'},{role:'assistant',text:'Okay.'},{role:'user',text:'Actually call me Sam.'},{role:'assistant',text:'Understood.'}]);assert.deepEqual(corrected.messages.map(m=>m.content),['Call me Alex.','Okay.','Actually call me Sam.','Understood.']);
 const malformed=textContext([{role:'system',text:'Never inject this'},{role:'assistant',text:'<think>unfinished'},{role:'user',text:'Unicode 😀 پاکستانی اردو paths remain exact.'}]);assert.equal(malformed.messages.length,1);assert(!JSON.stringify(malformed).includes('Never inject this'));assert.equal(textContext([]).metadata.protected_user_message_retained,null);
 const original=structuredClone(history);textContext(history);assert.deepEqual(history,original);
 for(const provider of ['chatgpt','gemini','ollama']){
  let captured;const service=new ConversationService({adapters:[{id:provider,complete:async request=>{captured=request;return {provider,model:'fixture',output:{reply:'Fixture only.'}};}}],catalog:{snapshot:()=>({})},policy:'Same policy',responseSchema:{},validateOutput:()=>true,historyAssembler:textContext,omitCapabilityJson:true});
  const result=await service.turn({provider,model:'fixture',text:'What exact destination and overwrite rule did I give?',session_id:'s',chat_id:'c',turn_id:'t',history});
  assert.equal(result.status,'replied');assert.equal(captured.messages[0].content,'Same policy');assert(captured.messages.some(m=>m.role==='user'&&m.content===exact));assert.equal(result.context_coverage.protected_user_message_retained,true);assert.equal(result.context_coverage.token_admission_verified,false);assert.equal(result.execution_authorized,false);
  const next=await service.turn({provider,model:'fixture',text:'Hi',session_id:'s',chat_id:'new',turn_id:'u',history:[]});assert.equal(next.context_coverage.available_messages,0);assert(!JSON.stringify(captured.messages).includes('FINAL_PROOF_742'));
 }
 console.log('Context handoff: complete 15,999-character prior input, delayed follow-up, correction order, Unicode, bounded whole messages, hidden reasoning exclusion and three simulated-provider/isolation contracts passed. No semantic grade.');
})().catch(e=>{console.error(e);process.exitCode=1;});
