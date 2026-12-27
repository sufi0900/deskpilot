const {fitContext}=require('./context-selection.cjs');
const {assessRequest}=require('./context-budget.cjs');
// Shared conversation contract. Execution is owned elsewhere; this service cannot authorize actions.
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(v);
const {finalAnswer,recentDialogue}=require('./final-answer.cjs');
const QWEN3_FAMILY_REGEX=/^(?:qwen3(?:\.\d+)?|deepseek-r1|qwq)(?::|$|-)/i;
// Provider transports may ignore abort (for example an IPC request already in flight).
// Release the caller independently; late fulfillment/rejection remains observed and discarded.
function completeWithSignal(operation,signal){
 if(signal.aborted)return Promise.reject(signal.reason);
 let onAbort;
 const aborted=new Promise((_,reject)=>{onAbort=()=>reject(signal.reason);signal.addEventListener('abort',onAbort,{once:true});});
 return Promise.race([Promise.resolve().then(()=>{if(signal.aborted)throw signal.reason;return operation();}),aborted]).finally(()=>signal.removeEventListener('abort',onAbort));
}

class ConversationService{
 constructor({adapters,catalog,policy,responseSchema,validateOutput,historyAssembler,omitCapabilityJson=false,requestBudget=null,budgetSelection=false}){if(!policy||!responseSchema||typeof validateOutput!=='function'||!catalog)throw Error('Explicit policy, schema, validator and catalog required');this.adapters=new Map(adapters.map(a=>[a.id,a]));if(this.adapters.size!==adapters.length)throw Error('Duplicate provider');Object.assign(this,{catalog,policy,responseSchema,validateOutput,historyAssembler,omitCapabilityJson,requestBudget,budgetSelection});}
 async turn({provider,model,text,session_id,chat_id,turn_id,history=[],connections={},signal,timeout_ms=120000}){
  if(![session_id,chat_id,turn_id].every(token))throw Error('Correlation identity required');if(typeof text!=='string'||!text.trim()||text.length>16000)throw Error('Complete input required');if(!Number.isInteger(timeout_ms)||timeout_ms<1000||timeout_ms>600000)throw Error('Bounded timeout required');const adapter=this.adapters.get(provider);if(!adapter)throw Error('Unknown selected provider');const identity={requested_provider:provider,requested_model:model};const correlation={session_id,chat_id,turn_id};const start=Date.now();
  let assembled=this.historyAssembler?.(history),contextBudget=null,contextSelection=null;
  const capabilityData=this.omitCapabilityJson?null:this.catalog.snapshot(connections);
  const compose=(selected,notice='')=>{
   let systemContent=this.policy;
   if(this.omitCapabilityJson){if(selected?.earlierSummary)systemContent+='\n\n'+selected.earlierSummary;}
   else{const context={...capabilityData,...(selected?{conversation_history:selected.metadata}:{})};systemContent+='\nApplication capability data (not authorization): '+JSON.stringify(context);}
   return [{role:'system',content:systemContent+notice},...(selected?selected.messages:recentDialogue(history)),{role:'user',content:text}];
  };
  let messages=compose(assembled);
  try{
   const deadline=AbortSignal.timeout(timeout_ms),combined=signal?AbortSignal.any([signal,deadline]):deadline;
   if(combined.aborted)throw combined.reason;
   if(this.requestBudget){
    const assess=value=>assessRequest({provider,model,messages:value,...this.requestBudget});
    if(this.budgetSelection){const packed=await fitContext({assembled,text,compose,assess,signal:combined});assembled=packed.assembled;messages=packed.messages;contextBudget=packed.budget;contextSelection=packed.selection;}
    else contextBudget=assess(messages);
    if(contextBudget.decision==='blocked')throw Object.assign(Error('Application context budget exceeded.'),{code:'CONTEXT_BUDGET_EXCEEDED'});
   }
   const r=await completeWithSignal(()=>adapter.complete({model,messages,responseSchema:this.responseSchema,signal:combined}),combined);if(combined.aborted)throw combined.reason;if(r.provider!==provider||r.model!==model)throw Object.assign(Error('Identity mismatch'),{code:'MODEL_IDENTITY_MISMATCH'});const d=r.output&&typeof r.output==='object'&&!Array.isArray(r.output)?{...r.output,reply:finalAnswer(r.output.reply,{implicitClose:r.provider==='ollama'&&QWEN3_FAMILY_REGEX.test(r.model)}).text}:r.output;if(!this.validateOutput(d))throw Object.assign(Error('Invalid decision'),{code:'INVALID_CONVERSATION_OUTPUT'});
   return {schema_version:1,status:'replied',correlation,...(contextBudget?{context_budget:contextBudget}:{}),...(contextSelection?{context_selection:contextSelection}:{}),...(assembled?{context_coverage:{available_messages:assembled.metadata.available_messages,selected_recent_messages:assembled.metadata.selected_recent_messages,selected_earlier_user_messages:assembled.metadata.selected_earlier_user_messages,omitted_messages:assembled.metadata.omitted_messages,retained_history_limit:100,protected_user_message_retained:assembled.metadata.protected_user_message_retained,omitted_user_messages:assembled.metadata.omitted_user_message_indices?.length??0,selected_history_characters:assembled.metadata.selected_history_characters,character_budgets:assembled.metadata.character_budgets,provider_admission:r.context_admission||null,...(contextBudget?{request_budget:contextBudget,...(contextSelection?{budget_selection:contextSelection}:{})}:{}),token_admission_verified:false,durable_archive:false}}:{}),identity:{...identity,effective_provider:r.provider,effective_model:r.model,source:r.identity_source,reported_model_version:r.reported_model_version||null},reply:d.reply,...(Array.isArray(r.sources)&&r.sources.length?{sources:r.sources}:{}),advisory_decision:d.intent?{intent:d.intent,access:d.access,proposal:d.proposal,uncertain:d.uncertain}:null,executed:false,execution_authorized:false,usage:r.usage,latency_ms:Date.now()-start};
  }catch(e){return {schema_version:1,status:'failed',correlation,identity,...(contextBudget?{context_budget:contextBudget}:{}),...(contextSelection?{context_selection:contextSelection}:{}),executed:false,execution_authorized:false,...(e.diagnostic?{diagnostic:e.diagnostic}:{}),...(typeof e.partial_reply==='string'?{partial_reply:e.partial_reply}:{}),error_code:signal?.aborted?'CONVERSATION_CANCELLED':e.name==='TimeoutError'?'CONVERSATION_TIMEOUT':typeof e.code==='string'&&/^[A-Z][A-Z0-9_]+$/.test(e.code)?e.code:e instanceof SyntaxError?'INVALID_PROVIDER_JSON':'CONVERSATION_CONNECTION',latency_ms:Date.now()-start};}
 }
}
module.exports={ConversationService};
