// Interpretation-only provider evaluation: generated tool calls are scored, NEVER dispatched.
const fs=require('fs'),path=require('path');
const cases=require('../knowledge/provider-evaluation-cases.json');
function score(message,test){const calls=message?.tool_calls||[];const chosen=calls.find(x=>x.function?.name==='record_task_intent');let args={};try{args=typeof chosen?.function.arguments==='string'?JSON.parse(chosen.function.arguments):chosen?.function.arguments||{};}catch{}const actual=(args.operations||[]).map(x=>({target:x.target,operation:x.operation,value:x.value||''})).sort((a,b)=>a.target.localeCompare(b.target));const expected=[...test.expected_operations].sort((a,b)=>a.target.localeCompare(b.target));return {tool_selected:!!chosen,intent_correct:args.transition===test.expected_transition&&JSON.stringify(actual)===JSON.stringify(expected),transition:args.transition||null};}
async function evaluate(provider,options){
 if(provider.current||provider.evaluating)throw Error('End the current assistant session before provider evaluation.');
 const {model}=options,engine=options.provider;
 if(!['groq','ollama'].includes(engine)||typeof model!=='string'||!model.trim()||model.length>120)throw Error('Choose Groq or Ollama and an exact model.');
 provider.evaluating=true;provider.evaluationAbort=new AbortController();const timer=setTimeout(()=>provider.evaluationAbort.abort(),120000);
 try{
 const results=[];let halted=false;
 for(const retrieval of [false,true]){
  if(halted||provider.evaluationAbort.signal.aborted)break;
  const c={provider:engine,model,enabledTools:new Set(['record_task_intent','ask_owner_question','operate_practice_task'])};
  for(const test of cases){let guidance='';try{if(retrieval){const k=await provider.request('POST','/knowledge/search',{query:test.input,limit:2});guidance='Reference hints only: '+JSON.stringify(k.records.map(x=>({id:x.id,text:x.text})));}const message=await provider.completion(c,[{role:'system',content:'This is an isolated evaluation. Interpret the owner turn using record_task_intent. Preserve omitted fields. No actual action will execute. '+test.context+' '+guidance},{role:'user',content:test.input}],provider.evaluationAbort.signal);results.push({id:test.id,retrieval,...score(message,test)});}catch(e){results.push({id:test.id,retrieval,tool_selected:false,intent_correct:false,error:String(e.message).slice(0,300)});halted=true;break;}}
 }
 const arms=[false,true].map(retrieval=>{const rows=results.filter(r=>r.retrieval===retrieval);return {retrieval,attempted:rows.length,planned:cases.length,tool_correct:rows.filter(x=>x.tool_selected).length,intent_correct:rows.filter(x=>x.intent_correct).length,errors:rows.filter(x=>x.error).length};});
 const report={provider:engine,model,at:new Date().toISOString(),kind:'provider_interpretation_only',arms,results,note:'Generated tool calls were not executed. This measures intent/tool selection on eight held-out cases, not live voice transcription or browser competence.'};
 const file=path.join(provider.root,'qualification-provider-report.json');fs.mkdirSync(provider.root,{recursive:true});fs.writeFileSync(file,JSON.stringify(report,null,2));return report;
 }finally{clearTimeout(timer);provider.evaluating=false;provider.evaluationAbort=null;}
}
module.exports={evaluate,score};
