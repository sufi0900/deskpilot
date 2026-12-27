const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs'),{ChatStore}=require('../desktop/chat-store.cjs');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-partial-'));
 const store=new ChatStore(dir,{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()});
 let body,limited=true;
 const session=new TextSession({store,fetchImpl:async(u,o)=>{
  body=JSON.parse(o.body);if(u.endsWith('/generate'))return {ok:true,json:async()=>({model:body.model,done:true})};
  return {ok:true,json:async()=>({model:body.model,done:true,done_reason:limited?'length':'stop',eval_count:2048,message:{thinking:'private reasoning',content:limited?'<think>hidden</think>Useful partial answer.':'A'.repeat(7000)}})};
 }});
 try{
  const r=await session.send({text:'Explain MCP and API',provider:'ollama',model:'qwen3:4b',fallback:false,webSearch:'off'});
  assert.equal(body.options.num_predict,2048);assert.equal(r.error_code,'OLLAMA_OUTPUT_LIMIT');assert.equal(r.partial_reply,'Useful partial answer.');assert.equal(r.diagnostic.finish_reason,'length');assert.equal(r.diagnostic.output_tokens,2048);
  assert.equal(session.state().messages.filter(m=>m.role==='assistant').length,0);assert.equal(session.state().busy,false);assert(!JSON.stringify(r).includes('hidden'));
  limited=false;const full=await session.send({text:'Explain briefly',provider:'ollama',model:'qwen3:4b',fallback:false,webSearch:'off'});assert.equal(full.status,'replied');assert.equal(full.reply.length,7000);
  console.log('Local partial answer preserved without false completion/history or reasoning leakage; longer completed answer accepted.');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
