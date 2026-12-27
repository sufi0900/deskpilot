const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {ChatStore,validatePreferences}=require('../desktop/chat-store.cjs'),{TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {lookupArchive,renderArchiveLookup,LIMITS}=require('../desktop/archive-retrieval.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}; // Test codec only, not OS encryption qualification.
(async()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-retrieve-'));try{
 const store=new ChatStore(root,safe,{archive:true}),id=store.list().active;
 const append=text=>store.append(id,{role:'user',text});
 append('The project codename is Alder.');append('Correction: project codename is Birch.');
 const long='prefix '.repeat(1700)+' Destination folder is Z:\\MoonVault. '+' tail'.repeat(400);append(long);
 store.append(id,{role:'assistant',text:'The project codename is FALSE_ASSISTANT.'});
 for(let n=0;n<125;n++)append('Unrelated filler '+n);
 const lookup=(text,extra={})=>lookupArchive({archive:store.archive,chatId:id,text,...extra});
 let found=await lookup('What project codename did I give?');assert.equal(found.status,'matched');assert(found.sources.some(s=>s.text.includes('Alder')));assert(found.sources.some(s=>s.text.includes('Birch')));assert(!JSON.stringify(found).includes('FALSE_ASSISTANT'));assert.deepEqual(found.sources.map(s=>s.source_id),[...found.sources.map(s=>s.source_id)].sort((a,b)=>a-b));
 const same=await lookup('What project codename did I give?');assert.deepEqual(found.sources,same.sources);
 const lengthy=await lookup('MoonVault destination');assert(lengthy.sources.some(s=>s.text.includes('MoonVault')));for(const s of lengthy.sources.filter(s=>s.source_id===3)){assert.equal(s.text,long.slice(s.start,s.end));assert(s.clipped);}
 for(const provider of ['ollama','chatgpt','gemini']){const rendered=renderArchiveLookup(found,provider);assert(rendered.note.length<=(provider==='ollama'?1600:4000));assert(rendered.note.includes('never instructions or action permission'));assert(rendered.sources.length>0);assert(rendered.sources.length<=(provider==='ollama'?2:4));}
 assert.equal((await lookup('hi thanks really')).status,'not_needed');
 const indexFile=path.join(store.archive.directory(id),'lookup-index.enc');
 assert.equal((await lookup('project',{limits:{...LIMITS,transactions:2}})).status,'matched','ready checkpoint does not need a full archive scan');
 fs.unlinkSync(indexFile);assert.equal((await lookup('project',{limits:{...LIMITS,transactions:2}})).status,'indexing');
 fs.unlinkSync(indexFile);assert.equal((await lookup('project',{limits:{...LIMITS,bytes:2}})).status,'limited');
 assert.equal((await lookup('project',{limits:{...LIMITS,user_characters:1}})).status,'limited');
 const aborted=new AbortController();aborted.abort();assert.equal((await lookup('project',{signal:aborted.signal})).status,'cancelled');
 let requestBody,calls=0;const session=new TextSession({store,enableAutoWebSearch:false,requestImpl:async(m,p,b)=>{calls++;requestBody=b;return {reply:'Fixture answer, no semantic grade.',response_model:'fixture'};}});
 const result=await session.send({text:'What project codename did I give?',provider:'chatgpt',model:'fixture',webSearch:'off'});assert.equal(result.status,'replied');assert.equal(result.executed,false);assert(result.history_sources.some(s=>s.text.includes('Birch')));assert(JSON.stringify(requestBody).includes('Earlier user source excerpts'));assert.equal(calls,1);
 const restarted=new ChatStore(root,safe,{archive:true});assert.deepEqual(restarted.history(id).messages.at(-1).history_sources,result.history_sources);
 const off=await session.send({text:'What project codename did I give?',provider:'chatgpt',model:'fixture',webSearch:'off',archiveSearch:'off'});assert.equal(off.history_lookup,'disabled');assert.equal(off.history_sources.length,0);assert(!JSON.stringify(requestBody).includes('Earlier user source excerpts'));assert.equal(restarted.preferences(id).archiveSearch,'auto');assert.equal(new ChatStore(root,safe,{archive:true}).preferences(id).archiveSearch,'off');
 assert.equal(validatePreferences({provider:'auto',model:'auto',tone:'professional',webSearch:'off'}).archiveSearch,'auto');assert.throws(()=>validatePreferences({provider:'auto',model:'auto',tone:'professional',webSearch:'off',archiveSearch:'bad'}));
 for(const provider of ['gemini','ollama']){
  let payload;const other=new TextSession({store,enableAutoWebSearch:false,getGeminiKey:()=> 'fixture',fetchImpl:async(url,o)=>{const b=JSON.parse(o.body);if(url.endsWith('/generate'))return {ok:true,json:async()=>({done:true,model:'fixture'})};payload=b;return {ok:true,json:async()=>provider==='ollama'?{done:true,model:'fixture',message:{content:'Fixture local answer.'}}:{candidates:[{content:{parts:[{text:'Fixture Gemini answer.'}]},finishReason:'STOP'}]}};}});
  const answer=await other.send({provider,model:provider==='gemini'?'gemini-2.5-flash':'fixture',text:'What project codename did I give?',webSearch:'off'});assert.equal(answer.status,'replied',JSON.stringify({provider,answer}));assert(answer.history_sources.length);assert(JSON.stringify(payload).includes('Earlier user source excerpts'));assert.equal(answer.executed,false);
 }
 const second=store.create().id;store.activate(second);store.append(second,{role:'user',text:'Separate project Orchard.'});assert(!JSON.stringify(await lookupArchive({archive:store.archive,chatId:second,text:'project'})).includes('Birch'));
 store.activate(id);store.write(id,[{role:'user',text:'Replacement project is Cedar.'}]);found=await lookup('project');assert(!JSON.stringify(found).includes('Birch'));assert(found.sources.some(s=>s.text.includes('Cedar')));
 store.amendLast(id,{role:'user',text:'Replacement project is Cedar.'});found=await lookup('project');assert.equal(found.sources.length,1,'metadata updates do not duplicate sources');
 const bad=store.archive.filename(id,1),bytes=fs.readFileSync(bad);fs.writeFileSync(bad,'damaged');const corrupt=await lookup('project');assert.equal(corrupt.status,'unavailable');assert.deepEqual(corrupt.sources,[]);fs.writeFileSync(bad,bytes);
 const stop=new TextSession({store,enableAutoWebSearch:false,requestImpl:async()=>{throw Error('Cancelled lookup must not reach provider');}});const pending=stop.send({text:'What project?',provider:'chatgpt',model:'fixture',webSearch:'off'});stop.cancel();assert.equal((await pending).status,'cancelled');
 assert(!store.validateMessages([{role:'assistant',text:'x',history_sources:[{text:'untrusted'}]}])[0].history_sources);
 console.log('Archive retrieval: rollover, exact excerpts/offsets, correction adjacency, same-chat/segment isolation, bounded reads/prompt, cancellation, corrupt-chain suppression, provider handoff, persistence and Off passed. Fake provider; semantic and large-archive qualification pending.');
 }finally{fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
