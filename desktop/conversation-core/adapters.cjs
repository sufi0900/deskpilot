const {audit}=require('../audit-trace.cjs');
const QWEN3_FAMILY_REGEX=/^(?:qwen3(?:\.\d+)?|deepseek-r1|qwq)(?::|$|-)/i;
function recordOllamaMetrics(d,model){
 const row={provider:'ollama',model};
 for(const [key,source] of Object.entries({elapsed_ms:'total_duration',model_load_ms:'load_duration',prompt_eval_ms:'prompt_eval_duration',generation_ms:'eval_duration'})){if(Number.isFinite(d[source])&&d[source]>=0)row[key]=Math.round(d[source]/100000)/10;}
 audit('provider.metrics',row);return row;
}
function failure(code,detail=''){return Object.assign(Error(detail?`${code}: ${detail}`:code),{code,detail});}
function modelId(model){if(typeof model!=='string'||!model.trim()||model.length>160)throw failure('MODEL_REQUIRED');}
const {finalAnswer}=require('./final-answer.cjs');
const {httpDiagnostic,connectionDiagnostic}=require('./provider-diagnostic.cjs');
const {isContextOverflow,guardStatus}=require('./local-context-guard.cjs');

function safeSourceUrl(value){
 try{
  const u=new URL(String(value||'').trim());
  return ['https:','http:'].includes(u.protocol)&&u.hostname&&!u.username&&!u.password?u.href:null;
 }catch{
  return null;
 }
}

function ollamaAdapter({fetchImpl=fetch,ordinaryText=false,numCtx=4096,temperature=0.7,probeBeforeWarmup=false,structuredPredict=1024,maxPredict=2048,allowTools=false,tools=null}={}){
 const effectivePredict=ordinaryText?maxPredict:structuredPredict;
 const chatOptions=ordinaryText?{temperature,top_p:0.8,top_k:20,min_p:0,num_ctx:numCtx,num_predict:effectivePredict}:{temperature:0,num_predict:structuredPredict,num_ctx:numCtx};
 return {
  id:'ollama',
  async warmup({model,signal}){
   modelId(model);
   let resolvedModel=model;
   if(probeBeforeWarmup){
    let tagRes;
    try{
     const pingSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(3500)]):AbortSignal.timeout(3500);
     tagRes=await fetchImpl('http://127.0.0.1:11434/api/tags',{method:'GET',signal:pingSignal});
    }catch(e){
     if(signal?.aborted)throw e;
     throw failure('OLLAMA_UNAVAILABLE','Local Ollama server is not running on 127.0.0.1:11434');
    }
    if(tagRes&&tagRes.ok){
     try{
      const tagData=await tagRes.json();
      const installed=(tagData?.models||[]).map(m=>m?.name||m?.model).filter(Boolean);
      if(installed.length&&!installed.includes(model)){
       const fallbackLocal=installed.find(n=>/qwen3\.5|9b|8b.*instruct|instruct.*8b/i.test(n))||installed.find(n=>/instruct/i.test(n))||installed.find(n=>/8b|9b/i.test(n)&&!/embed/i.test(n))||installed.find(n=>!/embed/i.test(n))||installed[0];
       if(fallbackLocal)resolvedModel=fallbackLocal;
      }
     }catch{}
    }
   }
   let r;
   try{
    r=await fetchImpl('http://127.0.0.1:11434/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},signal,body:JSON.stringify({model:resolvedModel,messages:[],think:false,stream:false,keep_alive:'60m',options:{num_ctx:numCtx}})});
   }catch(e){
    if(signal?.aborted)throw e;
    if(e?.name==='TimeoutError')throw failure('OLLAMA_WARMUP_TIMEOUT','Local model took too long to load into VRAM');
    throw failure('OLLAMA_UNAVAILABLE');
   }
   if(!r.ok)throw failure('OLLAMA_HTTP_'+r.status);
   const d=await r.json();recordOllamaMetrics(d,model);
   if(d.model!==resolvedModel||d.done!==true)throw failure('MODEL_IDENTITY_MISMATCH');
   return {provider:'ollama',model:d.model};
  },
  async complete({model,messages,responseSchema,tools:callTools,signal}){
   modelId(model);
   if(model.includes('://'))throw failure('INVALID_LOCAL_MODEL');
   const effectiveTools=Array.isArray(callTools)&&callTools.length?callTools:(Array.isArray(tools)&&tools.length?tools:null);
   let r;
   try{
    r=await fetchImpl('http://127.0.0.1:11434/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},signal,body:JSON.stringify({model,messages,...(effectiveTools?{tools:effectiveTools}:{}),...(ordinaryText?{truncate:false,shift:false}:{format:responseSchema}),think:false,stream:false,keep_alive:'60m',options:chatOptions})});
   }catch(e){
    if(signal?.aborted)throw e;
    if(e?.name==='TimeoutError')throw failure('OLLAMA_TIMEOUT','Local model timed out while generating reply');
    throw failure('OLLAMA_UNAVAILABLE');
   }
   if(!r.ok){
    const diagnostic=await httpDiagnostic(r);
    const err=failure(ordinaryText&&isContextOverflow(diagnostic)?'OLLAMA_CONTEXT_OVERFLOW':'OLLAMA_HTTP_'+r.status);
    err.diagnostic={http_status:r.status,...(ordinaryText?{context_guard:guardStatus(numCtx)}:{})};
    throw err;
   }
   const d=await r.json();recordOllamaMetrics(d,model);
   if(d.error){const err=failure(ordinaryText&&isContextOverflow({message:d.error})?'OLLAMA_CONTEXT_OVERFLOW':'OLLAMA_RESPONSE_ERROR');err.diagnostic={...(ordinaryText?{context_guard:guardStatus(numCtx)}:{})};throw err;}
   if(d.message?.tool_calls?.length&&!allowTools&&!effectiveTools)throw failure('UNEXPECTED_TOOL_CALL');
   if(d.model!==model)throw failure('MODEL_IDENTITY_MISMATCH');
   const isQwenReasoning=QWEN3_FAMILY_REGEX.test(model);
   if((ordinaryText?d.done!==true:d.done===false)||d.done_reason==='length'){
    if(!ordinaryText)throw failure('INCOMPLETE_PROVIDER_OUTPUT');
    const err=failure(d.done_reason==='length'?'OLLAMA_OUTPUT_LIMIT':'OLLAMA_MISSING_COMPLETION');
    err.diagnostic={finish_reason:String(d.done_reason||'unknown').slice(0,60),done:d.done===true,output_tokens:Number.isFinite(d.eval_count)?d.eval_count:null,input_tokens:Number.isFinite(d.prompt_eval_count)?d.prompt_eval_count:null,output_limit:effectivePredict};
    try{const clean=finalAnswer(d.message?.content||'',{implicitClose:isQwenReasoning});err.partial_reply=clean.text.slice(0,16000);}catch{}
    throw err;
   }
   const answer=finalAnswer(d.message?.content||'',{implicitClose:isQwenReasoning});
   const toolCalls=Array.isArray(d.message?.tool_calls)&&d.message.tool_calls.length?d.message.tool_calls:undefined;
   return {provider:'ollama',model:d.model,...(toolCalls?{tool_calls:toolCalls}:{}),...(ordinaryText?{context_admission:guardStatus(numCtx)}:{}),output:ordinaryText?{reply:answer.text,...(toolCalls?{tool_calls:toolCalls}:{})}:JSON.parse(answer.text),usage:{input_tokens:d.prompt_eval_count??null,output_tokens:d.eval_count??null},identity_source:'provider_response'};
  }
 };
}

function geminiAdapter({key,fetchImpl=fetch,ordinaryText=false,webSearch=false,strictModel=false}={}){
 return {
  id:'gemini',
  async complete({model,messages,responseSchema,signal}){
   modelId(model);
   if(!/^gemini-[a-z0-9.-]+$/.test(model))throw failure('INVALID_GEMINI_MODEL');
   const resolvedKey=typeof key==='function'?key():key;
   if(!resolvedKey)throw failure('GEMINI_NOT_CONFIGURED');
   const system=messages.filter(m=>m.role==='system').map(m=>m.content).join('\n');
   const contents=messages.filter(m=>m.role!=='system').map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]}));
   const generationConfig=ordinaryText
    ?{temperature:0.65,maxOutputTokens:2048}
    :{temperature:0,maxOutputTokens:4096,responseMimeType:'application/json',responseJsonSchema:responseSchema};
   const isFixture=/fixture|test/i.test(model);
   const modelsToTry=(!isFixture&&!strictModel)
    ?[...new Set([model,'gemini-2.5-flash','gemini-2.5-flash-lite','gemini-2.0-flash','gemini-flash-latest','gemini-flash-lite-latest','gemini-3.5-flash-lite','gemini-3.8-flash','gemini-3.1-flash-lite'])]
    :[model];
   let lastStatus=0,lastDiagnostic=null;
   for(const candidateModel of modelsToTry){
    const toolModes=[Boolean(ordinaryText&&webSearch)];
    for(const tryTools of toolModes){
     let r;
     try{
      const payload={systemInstruction:{parts:[{text:system}]},contents,generationConfig,...(tryTools?{tools:[{google_search:{}}]}:{})};
      r=await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models/'+candidateModel+':generateContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':resolvedKey},signal,body:JSON.stringify(payload)});
     }catch(e){
      if(signal?.aborted)throw e;
      const err=failure('GEMINI_CONNECTION_FAILED');err.diagnostic=connectionDiagnostic(e);throw err;
     }
     if(!r.ok){
      lastStatus=r.status;
      lastDiagnostic=await httpDiagnostic(r,resolvedKey);
      if((r.status===404||r.status===429||r.status===503)&&modelsToTry.length>1)break;
      const err=failure('GEMINI_HTTP_'+r.status);err.diagnostic=lastDiagnostic;throw err;
     }
     const d=await r.json(),parts=d.candidates?.[0]?.content?.parts||[];
     if(d.promptFeedback?.blockReason)throw failure('GEMINI_PROMPT_BLOCKED');
     if(d.candidates?.[0]?.finishReason&&d.candidates[0].finishReason!=='STOP')throw failure('INCOMPLETE_PROVIDER_OUTPUT');
     if(parts.some(p=>p.functionCall))throw failure('UNEXPECTED_TOOL_CALL');
     const rawText=parts.filter(p=>p.text&&!p.thought).map(p=>p.text).join('');
     const g=d.candidates?.[0]?.groundingMetadata||{};
     const groundedSources=(g.groundingChunks||[]).flatMap((x,idx)=>{
      const url=safeSourceUrl(x?.web?.uri);
      return url?[{id:'gs'+(idx+1),url,title:String(x?.web?.title||url).slice(0,240)}]:[];
     });
     if(ordinaryText){
      const answer=finalAnswer(rawText,{implicitClose:false});
      if(!answer.text.trim())throw failure('INCOMPLETE_PROVIDER_OUTPUT');
      return {provider:'gemini',model,output:{reply:answer.text},sources:groundedSources,usage:{input_tokens:d.usageMetadata?.promptTokenCount??null,output_tokens:d.usageMetadata?.candidatesTokenCount??null},identity_source:'request_model',reported_model_version:typeof d.modelVersion==='string'?d.modelVersion:(candidateModel!==model?candidateModel:null)};
     }
     return {provider:'gemini',model,output:JSON.parse(rawText),sources:groundedSources,usage:{input_tokens:d.usageMetadata?.promptTokenCount??null,output_tokens:d.usageMetadata?.candidatesTokenCount??null},identity_source:'request_model',reported_model_version:typeof d.modelVersion==='string'?d.modelVersion:null};
    }
   }
   const err=failure('GEMINI_HTTP_'+(lastStatus||404));if(lastDiagnostic)err.diagnostic=lastDiagnostic;throw err;
  }
 };
}

function chatgptAdapter({requestImpl,fetchImpl=fetch,webSearch=false}={}){
 return {
  id:'chatgpt',
  async complete({model,messages,signal}){
   modelId(model);
   if(signal?.aborted)throw signal.reason||failure('CONVERSATION_CANCELLED');
   if(typeof requestImpl==='function'){
    try{
     const reqBody=webSearch?{model,messages,web_search:true}:{model,messages};
     const d=await requestImpl('POST','/chatgpt/chat',reqBody);
     if(signal?.aborted)throw signal.reason||failure('CONVERSATION_CANCELLED');
     if(!d||typeof d.reply!=='string'||!d.reply.trim())throw failure('INCOMPLETE_PROVIDER_OUTPUT');
     const nativeSources=Array.isArray(d.sources)?d.sources.flatMap((s,idx)=>{
      const url=safeSourceUrl(s?.url);
      return url?[{id:'cs'+(idx+1),url,title:String(s?.title||url).slice(0,240)}]:[];
     }):[];
     return {
      provider:'chatgpt',
      model,
      output:{reply:d.reply.trim()},
      sources:nativeSources,
      usage:d.usage||{input_tokens:null,output_tokens:null},
      identity_source:d.response_model?'provider_response':'request_model',
      reported_model_version:typeof d.response_model==='string'?d.response_model:null
     };
    }catch(e){
     if(signal?.aborted)throw e;
     const msg=String(e.message||e||'');
     const code=(/^([A-Z][A-Z0-9_]+):/.exec(msg)||[])[1]||(typeof e.code==='string'&&/^[A-Z][A-Z0-9_]+$/.test(e.code)?e.code:'CHATGPT_UNAVAILABLE');
     throw failure(code,msg);
    }
   }
   throw failure('CHATGPT_NOT_CONFIGURED');
  }
 };
}

module.exports={ollamaAdapter,geminiAdapter,chatgptAdapter,recordOllamaMetrics,QWEN3_FAMILY_REGEX};
