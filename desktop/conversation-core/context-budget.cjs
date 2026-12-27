// Exact application-envelope bytes; token counts remain explicitly approximate.
const DEFAULT_BYTES=Object.freeze({ollama:32768,lmstudio:65536,gemini:131072,chatgpt:131072,openai:131072,anthropic:131072,groq:65536,openrouter:131072,deepseek:131072,mistral:131072,xai:131072,custom:131072});
function assessRequest({provider,model,messages,numCtx=null,search=false,maxInputBytes=DEFAULT_BYTES[provider]}){
 if(!Object.hasOwn(DEFAULT_BYTES,provider)||!Array.isArray(messages)||messages.length<2||messages.some(m=>!['system','user','assistant'].includes(m.role)||typeof m.content!=='string')||!Number.isSafeInteger(maxInputBytes)||maxInputBytes<1||maxInputBytes>1048576)throw Object.assign(Error('Invalid application context budget.'),{code:'INVALID_CONTEXT_BUDGET'});
 if(provider==='ollama'&&(!Number.isSafeInteger(numCtx)||numCtx<1))throw Object.assign(Error('Invalid local context window.'),{code:'INVALID_CONTEXT_BUDGET'});
 const bytes=s=>Buffer.byteLength(s,'utf8'),wire=JSON.stringify({model,messages,...(search&&provider==='chatgpt'?{web_search:true}:{})});
 const current=bytes(messages.at(-1).content),system=messages.filter(m=>m.role==='system').reduce((n,m)=>n+bytes(m.content),0),history=messages.slice(0,-1).filter(m=>m.role!=='system').reduce((n,m)=>n+bytes(m.content),0);
 const inputBytes=bytes(wire),estimated=Math.ceil((current+system+history)/4)+8*messages.length+128;
 const contextTokens=provider==='ollama'&&Number.isSafeInteger(numCtx)&&numCtx>0?numCtx:null;
 const reserve=2048,safety=64;let reason=null;
 if(inputBytes>maxInputBytes)reason='application_input_bytes';
 else if(contextTokens!==null&&estimated+reserve+safety>contextTokens)reason='estimated_local_context';
 return {schema_version:1,decision:reason?'blocked':'allowed_with_unverified_tokens',reason,provider,requested_model:model,measurement_scope:'application_message_envelope',input_serialized_bytes:inputBytes,max_input_bytes:maxInputBytes,components:{system_and_evidence_utf8_bytes:system,recent_messages_utf8_bytes:history,current_input_utf8_bytes:current,json_encoding_and_envelope_bytes:inputBytes-system-history-current},estimated_input_tokens:estimated,estimate_method:'ceil(content_utf8_bytes / 4) + 8 per message + 128; heuristic, not tokenizer output',reply_reserve_tokens:reserve,reply_reserve_basis:provider==='chatgpt'?'planning_only_transport_output_cap_unknown':'existing_transport_maximum_2048',transport_output_limit_tokens:provider==='chatgpt'?null:2048,safety_reserve_tokens:safety,configured_context_tokens:contextTokens,estimated_total_with_reserves:estimated+reserve+safety,provider_context_limit_verified:false,token_admission_verified:false,provider_added_context:search&&provider!=='ollama'?'hosted_search_context_unmeasured':'provider_internal_formatting_unmeasured',input_changed:false};
}
module.exports={assessRequest,DEFAULT_BYTES};
