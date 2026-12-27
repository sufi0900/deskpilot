const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {shouldSearchWeb,needsSelfSearchRetry,buildSearchQuery,searchWeb,scoreResultAuthority}=require('../desktop/conversation-core/web-search.cjs');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {ChatStore}=require('../desktop/chat-store.cjs');
const {runSimulation}=require('../evaluation/multi-angle-continuity-qa.cjs');

const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};

(async()=>{
 // 1. Reproduce & verify fix for Screenshot 1 (image_251fa3.png):
 // Turn 1: "ok what is the latest gpt model" -> Turn 2: "what is the most powerful gpt model" -> Turn 3: "what is the three latest ai model release"
 const turn1Decision=shouldSearchWeb('ok what is the latest gpt model',[],'auto');
 assert.equal(turn1Decision.shouldSearch,true);

 const historyAfterTurn1=[
  {role:'user',text:'ok what is the latest gpt model'},
  {
   role:'assistant',
   text:'As of October 20, 2026, the latest released model is GPT-6.1 Sol, while GPT-6 Astra is the flagship model.',
   search:{used:true,query:'latest gpt model',mode:'auto'},
   sources:[
    {id:'s1',url:'https://deploymentsafety.openai.com/gpt-6-1-sol',title:'Addendum to GPT-6 Astra System Card: GPT-6.1 Sol'},
    {id:'s2',url:'https://developers.openai.com/api/docs/models',title:'Compare models | OpenAI API'}
   ]
  }
 ];

 // Turn 2 ("what is the most powerful gpt model") MUST trigger search / multi-angle verification!
 const turn2Decision=shouldSearchWeb('what is the most powerful gpt model',historyAfterTurn1,'auto');
 assert.equal(turn2Decision.shouldSearch,true);

 // Turn 3 ("what is the three latest ai model release") MUST trigger search!
 const turn3Decision=shouldSearchWeb('what is the three latest ai model release',historyAfterTurn1,'auto');
 assert.equal(turn3Decision.shouldSearch,true);

 // Social reactions ("good") and evergreen questions ("explain mcp vs api") after Turn 1 STILL do NOT trigger search (credit protection)
 assert.equal(shouldSearchWeb('good',historyAfterTurn1,'auto').shouldSearch,false);
 assert.equal(shouldSearchWeb('explain mcp vs api',historyAfterTurn1,'auto').shouldSearch,false);

 // 2. Verify expanded anti-retraction / knowledge-gap detector catches exact wording from Screenshot 1:
 const screenshot1FailureReply='I need to correct my previous reply: I don\'t have verified evidence for "GPT-6 Astra" or "GPT-6.1 Sol," so I shouldn\'t have presented them as real releases. I can\'t reliably name the most powerful GPT model currently available without checking OpenAI\'s latest listings.';
 assert.equal(needsSelfSearchRetry(screenshot1FailureReply),true);

 // 3. Verify Official-Domain Priority Ranking for Local & Cloud search:
 const wikiItem={url:'https://en.wikipedia.org/wiki/GPT-5',title:'GPT-5 — Wikipedia',snippet:'GPT-5 is a large language model.',source:'wikipedia'};
 const openaiOfficial={url:'https://developers.openai.com/api/docs/models',title:'Compare models | OpenAI API',snippet:'GPT-6 Astra is our most capable model; GPT-6.1 Sol is our latest release.',source:'web'};
 assert(scoreResultAuthority(openaiOfficial,'latest gpt model')>scoreResultAuthority(wikiItem,'latest gpt model'));

 // 4. Run full 10-turn + 110-filler-turn (120-turn long-horizon) simulation on both ChatGPT and Local Ollama (qwen3:8b):
 const cloudQa=await runSimulation({provider:'chatgpt',model:'gpt-6.1-sol',insertLongHorizonTurns:110});
 assert.equal(cloudQa.status,'passed');
 assert.equal(cloudQa.search_calls_total,3); // Only Turns 1, 2, 3 searched; Turns 4–10 used 0 search credits!
 assert(cloudQa.evidence_ledger_entries>=1);
 assert.equal(cloudQa.last_system_prompt_has_evidence_ledger,true);

 const localQa=await runSimulation({provider:'ollama',model:'qwen3:8b',insertLongHorizonTurns:110});
 assert.equal(localQa.status,'passed');
 assert.equal(localQa.search_calls_total,3);
 assert.equal(localQa.last_system_prompt_has_evidence_ledger,true);

 // 5. Verify Two-Pass Anti-Retraction Recovery when a model attempts to retract Turn 1 on an unsearched follow-up:
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ma1-retract-'));
 try{
  const store=new ChatStore(dir,safe);
  let calls=0;
  const session=new TextSession({
   store,
   autoFailover:true,
   enableAutoWebSearch:true,
   searchImpl:async(q)=>({
    query:q,
    sources:[{id:'s1',url:'https://developers.openai.com/api/docs/models',title:'Compare models | OpenAI API',snippet:'GPT-6 Astra is most powerful; GPT-6.1 Sol is newest.'}],
    contextText:'\n\nLive Web Search Results:\n[1] Compare models | OpenAI API'
   }),
   requestImpl:async(m,p,b)=>{
    calls++;
    if(calls===1){
     return {reply:screenshot1FailureReply,response_model:'gpt-6.1-sol'};
    }
    return {reply:'**GPT-6 Astra** is OpenAI\'s most capable flagship model, while **GPT-6.1 Sol** is the newest release ([Compare models](https://developers.openai.com/api/docs/models)).',response_model:'gpt-6.1-sol'};
   }
  });
  const recovered=await session.send({text:'Compare those two options for my workflow',provider:'chatgpt',model:'gpt-6.1-sol',webSearch:'auto',fallback:false});
  assert.equal(calls,2);
  assert.equal(recovered.status,'replied');
  assert(!needsSelfSearchRetry(recovered.reply));
  assert(recovered.reply.includes('GPT-6 Astra'));
 }finally{
  fs.rmSync(dir,{recursive:true,force:true});
 }

 console.log('MA1 multi-angle continuity, anti-retraction recovery, official-domain authority ranking, and 120-turn long-horizon evidence ledger passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
