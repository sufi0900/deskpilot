const assert=require('assert');
const fs=require('fs');
const os=require('os');
const path=require('path');
const {ChatStore}=require('../desktop/chat-store.cjs');
const {TextSession}=require('../desktop/conversation-core/text-session.cjs');
const {buildRuntimeSnapshot,buildRuntimeAwarenessNote,isSelfAwarenessQuery}=require('../desktop/conversation-core/runtime-awareness.cjs');
const {stripMarkdownForSpeech,toSpokenSummary,voiceSearchProgressCue}=require('../desktop/conversation-core/voice-delivery.cjs');
const {enrichTaskTurnContext}=require('../desktop/conversation-core/task-intelligence-bridge.cjs');
const {SpeechOutput}=require('../desktop/speech-output.cjs');

const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};

async function runReadinessTests(){
 console.log('=== Long-Term Agent & Dual-Mode Voice Readiness Suite ===');

 const snap=buildRuntimeSnapshot({
  provider:'chatgpt',
  model:'gpt-5.4-thinking',
  routingMode:'auto',
  webSearchMode:'auto',
  modality:'voice_call',
  channel:'live_voice_call'
 });
 assert.strictEqual(snap.requested_provider,'chatgpt');
 assert.strictEqual(snap.active_provider,null);
 assert.strictEqual(snap.requested_model,'gpt-5.4-thinking');
 assert.strictEqual(snap.active_model,null);
 assert.strictEqual(snap.active_modality,'voice_call');
 assert.ok(isSelfAwarenessQuery('Which GPT model are you using right now?'));
 assert.ok(isSelfAwarenessQuery('What can you do and can you browse the web?'));
 assert.ok(!isSelfAwarenessQuery('Explain how a B-tree database index works.'));

 const note=buildRuntimeAwarenessNote({
  text:'Which AI model are you running right now?',
  provider:'ollama',
  model:'qwen3:8b',
  routingMode:'single',
  webSearchMode:'auto',
  modality:'text'
 });
 assert.ok(note.includes('qwen3:8b'),'Runtime awareness note should include active model');
 assert.ok(note.includes('Local Ollama Runtime'),'Runtime awareness note should include active provider label');

 const markdownReply=`### Latest OpenAI Models\n\n**GPT-5.4** ([OpenAI](https://openai.com/index/gpt-5-4/)) is the most capable frontier model.\n\n| Model | Best For |\n| --- | --- |\n| GPT-5.4 Pro | Deep reasoning |\n\n\`\`\`js\nconsole.log("hello");\n\`\`\``;
 const spoken=toSpokenSummary(markdownReply,{maxSentences:3,maxChars:320});
 assert.ok(!spoken.includes('https://'),'Spoken summary must strip raw URLs');
 assert.ok(!spoken.includes('|'),'Spoken summary must strip markdown table pipes');
 assert.ok(!spoken.includes('```'),'Spoken summary must strip code fences');
 assert.ok(spoken.includes('GPT-5.4'),'Spoken summary must preserve core factual answer');
 const cue=voiceSearchProgressCue('OpenAI latest GPT model 2026 official release');
 assert.ok(cue.startsWith('Checking the latest verified details on'),'Voice progress cue must be natural');

 const tmpDir=fs.mkdtempSync(path.join(os.tmpdir(),'pc-agent-voice-ready-'));
 const store=new ChatStore(tmpDir,safe);
 let capturedPrompt='';
 const mockFetch=async(url,opts={})=>{
  const u=String(url);
  if(u.includes('11434/api/tags')){
   return {ok:true,json:async()=>({models:[{name:'qwen3:8b',details:{family:'qwen3',parameter_size:'8B',quantization_level:'Q4_K_M'}}]})};
  }
  const b=opts?.body?JSON.parse(opts.body):{};
  if(u.endsWith('/generate')){
   return {ok:true,json:async()=>({model:b.model||'qwen3:8b',done:true})};
  }
  if(u.includes('11434/api/chat')){
   capturedPrompt=JSON.stringify(b.messages||[]);
   return {
    ok:true,
    json:async()=>({
     model:'qwen3:8b',
     done:true,
     done_reason:'stop',
     message:{content:'I am running on Local Ollama using the **qwen3:8b** model ([Ollama](https://ollama.com)), and **GPT-5.4** is the latest OpenAI frontier model ([OpenAI Models](https://platform.openai.com/docs/models)).'}
    })
   };
  }
  throw new Error('Unexpected URL: '+u);
 };
 const session=new TextSession({
  store,
  fetchImpl:mockFetch,
  searchImpl:async(q)=>({
   query:q,
   sources:[{title:'OpenAI Models',url:'https://platform.openai.com/docs/models',snippet:'GPT-5.4 is the latest frontier model.'}],
   contextText:'\n[1] OpenAI Models (https://platform.openai.com/docs/models)\nSnippet: GPT-5.4 is the latest frontier model.\n'
  }),
  enableAutoWebSearch:true
 });

 const voiceTurn=await session.send({
  text:'Which AI model are you using right now, and what is the latest OpenAI model?',
  provider:'ollama',
  model:'qwen3:8b',
  modality:'voice_call',
  webSearch:'auto'
 });
 assert.strictEqual(voiceTurn.status,'replied');
 assert.strictEqual(voiceTurn.modality,'voice_call');
 assert.ok(voiceTurn.spoken_reply&&!voiceTurn.spoken_reply.includes('https://'),'Voice turn must return sanitized spoken_reply');
 assert.ok(voiceTurn.voice_progress_cue,'Voice turn with web search must include a spoken progress cue');
 assert.ok(capturedPrompt.includes('Live Voice Call Delivery Policy'),'Voice call modality must inject voice delivery policy');
 assert.ok(capturedPrompt.includes('Selected Model ID: qwen3:8b'),'Self-awareness prompt must inject active model ID');

 const bridge=await enrichTaskTurnContext({
  text:'Open the browser and check the latest GPT model release notes',
  history:[{role:'user',content:'What is the latest GPT model?'},{role:'assistant',content:'GPT-5.4 is the latest frontier model.'}],
  evidenceLedger:[{query:'latest GPT model',summary:'GPT-5.4 is the latest frontier model.',sources:[{title:'OpenAI Models',url:'https://platform.openai.com/docs/models',snippet:'GPT-5.4 frontier model.'}]}],
  provider:'ollama',
  model:'qwen3:8b',
  webSearchMode:'auto',
  searchImpl:async(q)=>({
   query:q,
   sources:[{title:'OpenAI Release Notes',url:'https://help.openai.com/en/articles/release-notes',snippet:'GPT-5.4 and GPT-5.3 Instant release notes.'}],
   contextText:'\n[1] OpenAI Release Notes (https://help.openai.com/en/articles/release-notes)\nSnippet: GPT-5.4 and GPT-5.3 Instant release notes.\n'
  })
 });
 assert.strictEqual(bridge.web_search_triggered,true);
 assert.strictEqual(bridge.prior_evidence_count,1);
 assert.ok(bridge.enriched_instructions.includes('https://platform.openai.com/docs/models'),'Task bridge must carry prior conversation evidence into browser/task turns');
 assert.ok(bridge.enriched_instructions.includes('https://help.openai.com/en/articles/release-notes'),'Task bridge must inject live web search evidence into browser/task turns');

 const speech=new SpeechOutput({groq:{key:''},gemini:{key:''},piper:null});
 const prepared=speech.prepareSpokenText('**GPT-5.4** ([OpenAI](https://openai.com)) is ready.');
 assert.strictEqual(prepared,'GPT-5.4 (OpenAI) is ready.');

 console.log('ALL 5 AGENT & VOICE READINESS CHECKS PASSED (100%)');
}

if(require.main===module){
 runReadinessTests().catch(err=>{console.error(err);process.exit(1);});
}

module.exports={runReadinessTests};
