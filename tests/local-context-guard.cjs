const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {ollamaAdapter}=require('../desktop/conversation-core/adapters.cjs'),{isContextOverflow}=require('../desktop/conversation-core/local-context-guard.cjs');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs'),{ChatStore}=require('../desktop/chat-store.cjs');
(async()=>{
 const messages=[{role:'system',content:'Policy unchanged'},{role:'user',content:'Exact source prompt'}];let captured;
 const success={ok:true,json:async()=>({done:true,model:'fixture',message:{content:'Reply.'},prompt_eval_count:21,eval_count:4})};
 const adapter=ollamaAdapter({ordinaryText:true,numCtx:4096,fetchImpl:async(url,o)=>{captured=JSON.parse(o.body);return success;}});
 const result=await adapter.complete({model:'fixture',messages});assert.deepEqual(captured.messages,messages);assert.equal(captured.truncate,false);assert.equal(captured.shift,false);assert.equal(captured.options.num_ctx,4096);assert.equal(result.context_admission.enforcement_verified,false);assert.equal(result.usage.input_tokens,21);
 let schemaRequest;await ollamaAdapter({fetchImpl:async(url,o)=>{schemaRequest=JSON.parse(o.body);return {ok:true,json:async()=>({done:true,model:'fixture',message:{content:'{"reply":"ok"}'}})};}}).complete({model:'fixture',messages,responseSchema:{type:'object'}});assert(!Object.hasOwn(schemaRequest,'truncate'),'Structured task adapter remains unchanged');
 for(const msg of ['the input length exceeds the context length','request (5000 tokens) exceeds the available context size (4096 tokens)','exceed_context_size_error'])assert(isContextOverflow({message:msg}));
 assert(!isContextOverflow({message:'num_ctx is invalid'}));assert(!isContextOverflow({message:'model not found'}));
 for(const [status,message,expected] of [[500,'input length exceeds maximum context length','OLLAMA_CONTEXT_OVERFLOW'],[400,'Unknown option truncate','OLLAMA_HTTP_400'],[404,'model not found','OLLAMA_HTTP_404']]){
  const bad=ollamaAdapter({ordinaryText:true,fetchImpl:async()=>({ok:false,status,json:async()=>({error:message+' PRIVATE_ECHO'})})});
  await assert.rejects(()=>bad.complete({model:'fixture',messages}),e=>{assert.equal(e.code,expected);assert(!JSON.stringify(e.diagnostic).includes('PRIVATE_ECHO'));return true;});
 }
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-overflow-'));try{
  const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};const store=new ChatStore(dir,safe);let chats=0;
  const session=new TextSession({store,enableAutoWebSearch:false,ollamaNumCtx:4096,fetchImpl:async(url,o)=>{assert(url.startsWith('http://127.0.0.1:11434/'));if(url.endsWith('/generate'))return {ok:true,json:async()=>({model:'fixture',done:true})};assert(url.endsWith('/chat'));chats++;const b=JSON.parse(o.body);assert.equal(b.truncate,false);return {ok:false,status:500,json:async()=>({error:'input length exceeds the context length PRIVATE_ECHO'})};}});
  const response=await session.send({text:'Keep exact input',provider:'ollama',model:'fixture',webSearch:'off',fallback:false});assert.equal(response.status,'failed');assert.equal(response.error_code,'OLLAMA_CONTEXT_OVERFLOW');assert.equal(chats,1,'No unguarded retry');assert.deepEqual(store.history(store.list().active).messages.map(m=>m.role),['user']);assert.equal(session.current,null);assert(!JSON.stringify(response).includes('PRIVATE_ECHO'));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 console.log('Local context guard: no-truncation/shift request, honest unverified status, exact input, overflow classification, safe diagnostics, no downgrade retry or false saved success passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
