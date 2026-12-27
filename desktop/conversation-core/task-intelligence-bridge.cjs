// Shared Task-Intelligence Bridge
// Connects the Conversation Core's Web Search Engine, Conversation Evidence Ledger,
// Offline Reference Grounding, Runtime Self-Awareness, and Unified Three-Input Umbrella
// directly into Browser & PC Task execution sessions (ReasoningProvider / Live Task Agent).

const {shouldSearchWeb,buildSearchQuery,searchWeb}=require('./web-search.cjs');
const {localGuidance}=require('./local-guidance.cjs');
const {buildRuntimeAwarenessNote,buildRuntimeSnapshot}=require('./runtime-awareness.cjs');
let classifyInputCategory,buildUnifiedUmbrellaInstructions;
try{
 ({classifyInputCategory,buildUnifiedUmbrellaInstructions}=require('./unified-umbrella.cjs'));
}catch{
 classifyInputCategory=(m='text',r='')=>(r==='voice_call'||m==='voice_call')?'spoken_conversational':'written_structured';
 buildUnifiedUmbrellaInstructions=({modality='text',responseMode=''}={})=>({modality,category:classifyInputCategory(modality,responseMode),instructions:''});
}

function collectTaskEvidence(messages=[],evidenceLedger=[]){
 const out=[];
 const add=(s,query='',finding='')=>{
  if(!s||typeof s.url!=='string'||!/^https?:\/\//i.test(s.url))return;
  if(out.some(x=>x.url===s.url))return;
  out.push({
   title:String(s.title||s.url).slice(0,220),
   url:s.url.slice(0,1000),
   ...(s.snippet?{snippet:String(s.snippet).slice(0,320)}:{}),
   ...(query?{query:String(query).slice(0,140)}:{}),
   ...(finding?{finding:String(finding).slice(0,260)}:{})
  });
 };
 if(Array.isArray(evidenceLedger)){
  for(let i=evidenceLedger.length-1;i>=0;i--){
   const item=evidenceLedger[i];
   if(!item||!Array.isArray(item.sources))continue;
   for(const s of item.sources)add(s,item.query,item.summary);
   if(out.length>=8)break;
  }
 }
 return out;
}

async function enrichTaskTurnContext({
 text='',
 history=[],
 evidenceLedger=[],
 provider='groq',
 model='',
 webSearchMode='auto',
 modality='text',
 responseMode='',
 channel='browser_and_pc_task',
 fetchImpl=fetch,
 searchImpl=null,
 signal=undefined,
 onStage=()=>{}
}={}){
 const effectiveModality=responseMode==='voice_call'||modality==='voice_call'?'voice_call':modality==='voice_note'?'voice_note':'text';
 const inputCategory=classifyInputCategory(effectiveModality,responseMode);
 const umbrella=buildUnifiedUmbrellaInstructions({modality:effectiveModality,responseMode});
 const normalizedHistory=Array.isArray(history)?history.map(m=>({
  role:m.role,
  text:typeof m.content==='string'?m.content:(m.text||'')
 })):[];
 const priorEvidence=collectTaskEvidence(normalizedHistory,evidenceLedger);
 const runtimeNote=buildRuntimeAwarenessNote({
  text,
  provider,
  model,
  routingMode:'single',
  webSearchMode,
  modality:effectiveModality,
  channel
 });
 const decision=(webSearchMode==='on'||webSearchMode==='auto')
  ?shouldSearchWeb(text,normalizedHistory,webSearchMode)
  :{shouldSearch:false,reason:'search_disabled'};
 let webResult={query:'',sources:[],contextText:''};
 if(decision.shouldSearch){
  const query=buildSearchQuery(text,normalizedHistory);
  onStage({stage:'Searching the web',details:'Retrieving sources',long_task:true,at:Date.now()});
  try{
   if(typeof searchImpl==='function'){
    webResult=await searchImpl(query,{signal})||{query,sources:[],contextText:''};
   }else{
    webResult=await searchWeb(query,{fetchImpl,signal,maxResults:6,prioritizeOfficial:true,balanced:provider==='ollama'})||{query,sources:[],contextText:''};
   }
  }catch{
   webResult={query,sources:[],contextText:''};
  }
 }
 let groundingNote='';
 if(provider==='ollama'){
  groundingNote=localGuidance({searchActive:decision.shouldSearch,result:webResult,priorEvidence});
 }else{
  if(priorEvidence.length){
   const lines=priorEvidence.slice(0,6).map((s,idx)=>`[${idx+1}] ${s.title} (${s.url})${s.snippet?' — '+s.snippet:''}`);
   groundingNote+='\n\nRetrieved Evidence from Earlier Turns in This Session (source claims; verify support before asserting facts):\n'+lines.join('\n');
  }
  if(decision.shouldSearch&&webResult.contextText){
   groundingNote+=webResult.contextText;
  }
 }
 return {
  runtime_snapshot:buildRuntimeSnapshot({provider,model,routingMode:'single',webSearchMode,modality:effectiveModality,channel}),
  modality:effectiveModality,
  input_category:inputCategory,
  web_search_triggered:decision.shouldSearch,
  search_reason:decision.reason,
  search_query:webResult.query,
  sources:webResult.sources||[],
  prior_evidence_count:priorEvidence.length,
  runtime_instructions:runtimeNote,
  delivery_instructions:umbrella.instructions,
  grounding_instructions:groundingNote,
  enriched_instructions:runtimeNote+umbrella.instructions+groundingNote
 };
}

module.exports={
 collectTaskEvidence,
 enrichTaskTurnContext
};
