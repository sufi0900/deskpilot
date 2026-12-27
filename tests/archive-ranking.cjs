const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {ChatStore}=require('../desktop/chat-store.cjs'),{TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {lookupArchive,renderArchiveLookup,terms}=require('../desktop/archive-retrieval.cjs'),{queryWords}=require('../desktop/archive-ranking.cjs');
const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}; // Isolated codec fixture; not Windows encryption qualification.
(async()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'pcva-ranking-'));try{
 const store=new ChatStore(root,safe,{archive:true}),id=store.list().active;
 const add=text=>store.append(id,{role:'user',text});
 add('Our project codename is Copper Finch.');add('The delivery destination is R:\\CedarLab\\drop-47.');
 const long='unrelated '.repeat(1300)+' Our release policies are recorded in the handbook.';add(long);
 for(let n=0;n<35;n++)add('Unrelated observation '+n+'.');
 add('Correction: replace Copper Finch with Silver Heron.');const firstCorrection=store.archiveStatus(id).total_messages;
 for(let n=0;n<20;n++)add('Different unrelated observation '+n+'.');
 add('Update: replace Silver Heron with Golden Kite.');const lastCorrection=store.archiveStatus(id).total_messages;
 add('Correction: the Copper label belongs on the blue drawer.');const unrelatedRevision=store.archiveStatus(id).total_messages;
 for(let n=0;n<125;n++)add('Other unrelated observation '+n+'.');
 const lookup=(text,extra={})=>lookupArchive({archive:store.archive,chatId:id,text,...extra});
 const plural=await lookup('What are our delivery destinations?');assert(plural.sources.some(s=>s.source_id===2));
 const typo=await lookup('What is the delivry destinaton?');assert(typo.sources.some(s=>s.source_id===2));
 const policy=await lookup('What is our release policy?');const policySource=policy.sources.find(s=>s.source_id===3);assert(policySource);assert(policySource.text.includes('policies'));assert.equal(policySource.text,long.slice(policySource.start,policySource.end));assert(policySource.start>0);
 const correction=await lookup('What is our project codename?');for(const sourceId of [1,firstCorrection,lastCorrection])assert(correction.sources.some(s=>s.source_id===sourceId),'missing value-linked source '+sourceId);assert(correction.sources.length<=4);
 assert(correction.sources.find(s=>s.source_id===lastCorrection).text.includes('Golden Kite'));assert(!correction.sources.some(s=>s.source_id===unrelatedRevision),'one common word must not establish a reference link');
 const followup=await lookup('And now, which one is it?',{history:[{role:'user',text:'What is our project codename?'}]});assert(followup.sources.some(s=>s.source_id===lastCorrection));
 assert.equal(queryWords({text:'not now',history:[{role:'user',text:'project codename'}],terms}).contextual,false);
 const assistantOnly=await lookup('What about it?',{history:[{role:'assistant',text:'Project codename is FAKE.'},{role:'user',text:'hi'}]});assert.equal(assistantOnly.sources.length,0,'assistant claims must not anchor lookup');
 const unknown=await lookup('Where should the parcel go?');assert.equal(unknown.status,'no_match','unsupported zero-overlap paraphrase must not claim semantic recall');
 for(const provider of ['chatgpt','gemini','ollama']){const result=renderArchiveLookup(correction,provider);assert(result.note.length<=(provider==='ollama'?1600:4000));assert(result.note.includes('not proof of a correction'));if(provider!=='ollama')assert(result.sources.some(s=>s.source_id===lastCorrection));}
 // Numeric identifiers are exact; a nearby number must not be fuzzy-matched.
 const second=store.create().id;store.activate(second);store.append(second,{role:'user',text:'Archive identifier is REPORT-428.'});let result=await lookupArchive({archive:store.archive,chatId:second,text:'REPORT-429'});assert.equal(result.status,'no_match');assert(!JSON.stringify(result).includes('Golden Kite'));store.append(second,{role:'user',text:'Archive identifier is REPORT-٤٢٨.'});result=await lookupArchive({archive:store.archive,chatId:second,text:'REPORT-٤٢٩'});assert.equal(result.status,'no_match','Unicode numeric identifiers are also exact');
 store.activate(id);let request;
 const session=new TextSession({store,enableAutoWebSearch:false,requestImpl:async(m,p,b)=>{request=b;return {reply:'Synthetic response only.',response_model:'fixture'};}});
 const answer=await session.send({text:'What is our project codename?',provider:'chatgpt',model:'fixture',webSearch:'off'});assert.equal(answer.status,'replied');assert.equal(answer.executed,false);assert(answer.history_sources.some(s=>s.source_id===lastCorrection));assert(JSON.stringify(request).includes('Golden Kite'));assert(!request.tools);
 const typoReply=await session.send({text:'What is the delivry destinaton?',provider:'chatgpt',model:'fixture',webSearch:'off'});assert.equal(typoReply.status,'replied');assert(typoReply.history_sources.some(s=>s.source_id===2),'current submitted typo query must not block fuzzy expansion');assert(JSON.stringify(request).includes('CedarLab'));
 // Replacement epochs are still a hard boundary even for links and inherited topics.
 store.write(id,[{role:'user',text:'Replacement project codename is Willow.'}]);result=await lookup('What project codename?',{history:[{role:'user',text:'Copper Finch'}]});assert(!JSON.stringify(result).includes('Golden Kite'));assert(!JSON.stringify(result).includes('Silver Heron'));
 const stop=new AbortController();stop.abort();assert.equal((await lookup('project',{signal:stop.signal})).status,'cancelled');
 console.log('Archive ranking: plural/typo matching, exact long-source offsets, two-hop distant value references, user-only follow-up topic, exact numeric IDs, prompt caps, no-overlap unknown, replacement/chat isolation and unchanged no-action provider handoff passed. Synthetic evidence only; no general semantic or live-model grade.');
 }finally{fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
