const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {ChatStore}=require('../desktop/chat-store.cjs'),{TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {lookupArchive,renderArchiveLookup}=require('../desktop/archive-retrieval.cjs'),{rankCandidates}=require('../desktop/archive-ranking.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
const names=['Copper Finch','Silver Heron','Golden Kite','Violet Crane','Scarlet Raven','Indigo Sparrow','Amber Falcon','Crimson Eagle','Azure Robin','Cobalt Dove','Emerald Hawk','Ivory Swan'];
(async()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-corrections-'));try{
 const store=new ChatStore(root,safe,{archive:true});
 function seed(count){const id=store.create().id;store.activate(id);store.append(id,{role:'user',text:`Our project codename is ${names[0]}.`});for(let n=1;n<=count;n++){store.append(id,{role:'user',text:`Correction: replace ${names[n-1]} with ${names[n]}.`});store.append(id,{role:'user',text:`Unrelated weather observation number ${n}.`});}for(let n=0;n<110;n++)store.append(id,{role:'user',text:`Other unrelated observation number ${n}.`});return id;}
 const id=seed(6),query='What is our project codename?';
 const lookup=(chatId=id,text=query,extra={})=>lookupArchive({archive:store.archive,chatId,text,...extra});
 const full=await lookup();assert.equal(full.status,'matched');assert(full.sources.some(s=>s.text.includes(names[6])),'six-hop terminal revision must be selected');assert(full.sources.length<=4);assert(full.preferred_source_ids.includes(12));
 for(const provider of ['chatgpt','gemini','ollama']){const rendered=renderArchiveLookup(full,provider);assert(rendered.note.length<=(provider==='ollama'?1600:4000));assert(rendered.sources.some(s=>s.text.includes(names[6])));for(const s of rendered.sources){const canonical=store.archive.readTransaction(id,s.sequence).t.events.find(e=>e.id===s.source_id).message.text;assert.equal(s.text,canonical.slice(s.start,s.end));}}
 // Beyond the explicit depth cap, preserve uncertainty rather than claiming a complete chain.
 const deep=seed(10),limited=await lookup(deep);assert.equal(limited.status,'matched_limited');assert(limited.sources.length>0&&limited.sources.length<=4);assert(!limited.sources.some(s=>s.text.includes(names[10])),'terminal source is outside the tested depth bound');
 for(const provider of ['chatgpt','gemini','ollama']){const r=renderArchiveLookup(limited,provider);assert(r.note.includes('Later revisions may be missing'));assert(r.note.includes('Do not assert'));assert(r.note.length<=(provider==='ollama'?1600:4000));}
 // Branch fanout is separately bounded and disclosed; shared terms still mean candidates only.
 const records=[{id:1,tokens:['codename','ROOT-12345'],message:{text:'Codename ROOT-12345.'}},...Array.from({length:3},(_,n)=>({id:n+2,tokens:['root-12345','correction','branch'+n],message:{text:'Correction: replace ROOT-12345 with branch '+n+'.'}}))];
 // Anchor frequency must satisfy the existing rare-value condition; use a distinct numeric anchor per branch edge.
 records[0].tokens=['codename','anchor-12345','anchor-23456','anchor-34567'];records.slice(1).forEach((r,n)=>r.tokens=['anchor-'+['12345','23456','34567'][n],'correction']);
 const branch=await rankCandidates({records,words:['codename'],omitted:new Set(),check:()=>{}});assert.equal(branch.linkLimitReached,true);assert(branch.linked.length<=2);
 let request;store.activate(deep);const session=new TextSession({store,enableAutoWebSearch:false,requestImpl:async(_,route,body)=>{assert.equal(route,'/chatgpt/chat');request=body;return {reply:'The available revision chain is incomplete, so I cannot confirm the latest codename.',response_model:'fixture'};}});
 const result=await session.send({text:query,provider:'chatgpt',model:'fixture',webSearch:'off'});assert.equal(result.status,'replied',result.error_code);assert.equal(result.history_lookup,'matched_limited');assert.equal(result.executed,false);assert(request.messages[0].content.includes('Later revisions may be missing'));assert(!request.tools);assert.equal(new ChatStore(root,safe,{archive:true}).history(deep).messages.at(-1).history_lookup,'matched_limited');
 const off=await session.send({text:query,provider:'chatgpt',model:'fixture',webSearch:'off',archiveSearch:'off'});assert.equal(off.history_lookup,'disabled');assert(!request.messages[0].content.includes('Value-reference traversal'));
 const other=store.create().id;assert.equal((await lookup(other)).status,'no_match');
 const stop=new AbortController();stop.abort();assert.equal((await lookup(id,query,{signal:stop.signal})).status,'cancelled');
 store.write(id,[{role:'user',text:'Replacement project codename is Willow.'}]);const replaced=await lookup(id);assert(!JSON.stringify(replaced).includes(names[6]));
 console.log('Archive corrections: six-hop terminal revision, exact verified excerpts/provider caps, depth and branch uncertainty, model warning, persisted UI status, Off, chat/replacement isolation and cancellation passed. Simulated provider only; semantic interpretation remains unqualified.');
 }finally{fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
