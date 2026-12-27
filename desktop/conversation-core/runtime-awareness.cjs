const {capabilityNote}=require('./controller-capabilities.cjs');
const {capabilityRegistrySummary}=require('./capability-registry.cjs');
const {settingsTransition}=require('./turn-settings.cjs');
// Runtime selection, response identity and unified channel capability metadata

const DEFAULT_MODEL_REGISTRY={
 version:'2026.10',
 providers:{
  chatgpt:{
   display_name:'ChatGPT Plus (OpenAI Cloud)',
   known_families:['GPT-5.4','GPT-5.4 Thinking','GPT-5.4 Pro','GPT-5.3 Instant','GPT-5','GPT-4.1','GPT-4o','o3','o4-mini'],
   strengths:'Frontier reasoning, live web search synthesis, coding, and multi-turn instruction following.'
  },
  gemini:{
   display_name:'Google Gemini Cloud',
   known_families:['gemini-2.5-pro','gemini-2.5-flash','gemini-2.5-flash-lite','gemini-2.0-flash'],
   strengths:'Fast multimodal reasoning, Google Search grounding, long-context analysis, and low-latency responses.'
  },
  ollama:{
   display_name:'Local Ollama Runtime (On-Device)',
   known_families:['qwen3','llama3','deepseek-r1','gemma3','mistral','phi4'],
   strengths:'100% private offline inference on the local PC, augmented with live public web search and conversation evidence memory when online.'
  },
  groq:{
   display_name:'Groq Cloud Fast Inference',
   known_families:['llama-3.3-70b-versatile','openai/gpt-oss-20b','qwen/qwen3-32b'],
   strengths:'Ultra-low-latency reasoning, free tier, and Whisper/Orpheus voice pipelines.'
  },
  openai:{
   display_name:'OpenAI API',
   known_families:['gpt-4.1','gpt-4.1-mini','gpt-4o','gpt-4o-mini','o3-mini'],
   strengths:'Frontier coding, reasoning, and instruction following via OpenAI API key.'
  },
  anthropic:{
   display_name:'Anthropic Claude API',
   known_families:['claude-sonnet-4-5','claude-3-7-sonnet-latest','claude-3-5-haiku-latest'],
   strengths:'Nuanced analysis, long-context synthesis, and high-reliability coding via Anthropic API key.'
  },
  openrouter:{
   display_name:'OpenRouter Gateway',
   known_families:['llama-3.3-70b','deepseek-chat-v3','gemini-2.5-flash','claude-3.7-sonnet'],
   strengths:'Unified access to 300+ cloud models (including free tiers) through a single API key.'
  },
  deepseek:{
   display_name:'DeepSeek API',
   known_families:['deepseek-chat','deepseek-reasoner'],
   strengths:'High-value frontier coding and chain-of-thought reasoning.'
  },
  mistral:{
   display_name:'Mistral AI',
   known_families:['mistral-small-latest','mistral-large-latest','codestral-latest'],
   strengths:'Fast multilingual reasoning and code generation.'
  },
  xai:{
   display_name:'xAI (Grok)',
   known_families:['grok-3-mini','grok-3'],
   strengths:'Fast reasoning and real-world synthesis via xAI API.'
  },
  custom:{
   display_name:'Custom OpenAI-Compatible API',
   known_families:['custom'],
   strengths:'User-supplied OpenAI-compatible cloud or self-hosted endpoint.'
  },
  lmstudio:{
   display_name:'LM Studio / Local OpenAI Server',
   known_families:['local-model'],
   strengths:'100% private offline inference via local OpenAI-compatible server.'
  }
 },
 capabilities:{
  text_chat:'Multi-turn conversation, separately verified navigation-only requests, live public web search, persistent conversation evidence ledger, and model/provider switching.',
  voice_note:'Recorded speech transcribed into a written message; replies are silent by default with general task execution paused during recovery.',
  voice_call:'Real-time interactive two-way voice conversation with concise, natural spoken phrasing, instant barge-in cancellation, and spoken progress cues during web search.',
  browser_and_pc_tasks:capabilityNote
 }
};

const SELF_AWARENESS_QUERY_PATTERNS=/\b(which\s+(?:ai\s+|llm\s+)?model\s+(?:are\s+you|is\s+this|am\s+i\s+using|is\s+active|is\s+running)|what\s+(?:ai\s+|llm\s+)?model\s+(?:are\s+you|is\s+this|am\s+i\s+using)|who\s+are\s+you|what\s+provider\s+(?:are\s+you|is\s+active)|are\s+you\s+(?:chatgpt|gemini|ollama|qwen|local|cloud)|which\s+gpt\s+model\s+are\s+you|what\s+version\s+are\s+you|what\s+are\s+your\s+capabilities|what\s+can\s+you\s+do|what\s+u\s+can\s+do|can\s+you\s+search\s+the\s+web|can\s+you\s+browse|do\s+you\s+have\s+web\s+search)\b/i;

function sanitizeRuntimeIdentifier(value='',fallback='auto'){
 const clean=String(value||fallback).trim()
  .replace(/(?:sk-|gsk_|AIza)[A-Za-z0-9_-]+/g,'[redacted]')
  .replace(/[A-Za-z]:\\[^\s"']+/g,'[local-path]')
  .replace(/\/(?:Users|home|working_dir)\/[^\s"']+/g,'[local-path]');
 return clean.slice(0,120)||fallback;
}

function isSelfAwarenessQuery(text=''){
 return SELF_AWARENESS_QUERY_PATTERNS.test(String(text||'').trim());
}

function buildRuntimeSnapshot({provider='auto',model='auto',routingMode='auto',webSearchMode='auto',modality='text',channel='text_chat',customRegistry=null,effectiveIdentity=null,autoSearchEnabled=true}={}){
 const reg=customRegistry&&typeof customRegistry==='object'?customRegistry:DEFAULT_MODEL_REGISTRY;
 const requestedProvider=sanitizeRuntimeIdentifier(provider,'auto').toLowerCase();
 const requestedModel=sanitizeRuntimeIdentifier(model,'auto');
 const confirmed=effectiveIdentity&&(effectiveIdentity.source==='provider_response'||Boolean(effectiveIdentity.reported_model_version))&&['chatgpt','gemini','openai','anthropic','groq','openrouter','deepseek','mistral','xai','custom','lmstudio','ollama'].includes(effectiveIdentity.effective_provider)&&typeof effectiveIdentity.effective_model==='string'&&effectiveIdentity.effective_model.trim()&&effectiveIdentity.effective_model!=='auto';
 const activeProvider=confirmed?effectiveIdentity.effective_provider:null;
 const providerInfo=reg.providers?.[activeProvider||requestedProvider];
 const textChannel=channel==='text_chat';
 const searchEnabled=webSearchMode==='on'||webSearchMode==='force'||webSearchMode===true||(webSearchMode==='auto'&&autoSearchEnabled);
 return {
  assistant_name:'DeskPilot',requested_provider:requestedProvider,requested_model:requestedModel,
  active_provider:activeProvider,active_provider_label:providerInfo?.display_name||(activeProvider||requestedProvider),
  active_model:confirmed?sanitizeRuntimeIdentifier(effectiveIdentity.effective_model):null,
  identity_status:confirmed?'last_response_reported':'selected_not_confirmed',
  identity_source:confirmed?String(effectiveIdentity.source||'response_metadata').slice(0,80):'request_selection',
  routing_mode:routingMode==='single'||routingMode==='pinned'?'Standalone (Pinned Provider)':'Smart Auto Router (ChatGPT Plus -> Gemini -> Local Ollama)',
  web_search_mode:webSearchMode,web_search_allowed:Boolean(searchEnabled),active_modality:modality,active_channel:channel,
  known_model_families:[],
  capabilities:{
   conversation:'Conversation, explanations, and separately verified navigation-only requests.',
   web_search:searchEnabled?'Public search enabled by configuration; connection and successful retrieval are not guaranteed.':'Public search disabled for this turn.',
   browser_and_pc_tasks:capabilityNote,
   voice_call:'Voice formatting support exists; microphone, live calling, interruption and reconnect availability are not established by this snapshot.'
  },
  execution_available:false,
  capability_basis:'channel_and_configuration_only'
 };
}

function buildRuntimeAwarenessNote(options={}){
 const snap=buildRuntimeSnapshot(options);
 const facts={
  assistant:snap.assistant_name,
  capability_registry:capabilityRegistrySummary(),
  application_origin:'User-owned DeskPilot application; no vendor authorship is established by model selection.',
  selected_provider:sanitizeRuntimeIdentifier(options.selectedProvider||options.provider),
  selected_model:sanitizeRuntimeIdentifier(options.selectedModel||options.model),
  attempt_provider:snap.requested_provider,attempt_model:snap.requested_model,
  exact_serving_model:'Not confirmed before this response completes; a request ID is not independent serving-model evidence.',
  channel:snap.active_channel,
  web_search_mode:snap.web_search_mode,
  web_search_allowed:snap.web_search_allowed,
  web_search_attempted:options.searchAttempted===true,
  retrieved_source_count:Number.isInteger(options.sourceCount)&&options.sourceCount>=0?options.sourceCount:0,
  general_pc_execution_available:false,browser_read_controller_available:true,
  voice_connection_verified:false,
  configuration_transition:settingsTransition(options.previousSettings,options.currentSettings)
 };
 const current='\n\nCurrent application runtime facts (fresh for this turn; supersede older conversation claims about settings):\n'+JSON.stringify(facts)+'\nUse these facts only when asked about settings; never claim unverified actions.';
 if(!options.alwaysInclude&&!isSelfAwarenessQuery(options.text||''))return current;
 return current+`\n\nRuntime identity and capability context (metadata, not authorization):
- Assistant: ${snap.assistant_name}
- Selected Provider: ${snap.requested_provider} (${snap.active_provider_label})
- Selected Model ID: ${snap.requested_model}
- Last response-reported model: ${snap.active_model||'not confirmed'}
- Identity status: ${snap.identity_status}
- Channel: ${snap.active_channel}; requested modality: ${snap.active_modality}
- Conversation: ${snap.capabilities.conversation}
- Web search: ${snap.capabilities.web_search}
- Browser/PC execution: ${snap.capabilities.browser_and_pc_tasks}
- Voice: ${snap.capabilities.voice_call}
Describe the selection naturally when asked. If the selection is auto, do not guess an exact model. Never claim an action completed without a verified outcome.`;
}

module.exports={
 DEFAULT_MODEL_REGISTRY,
 SELF_AWARENESS_QUERY_PATTERNS,
 sanitizeRuntimeIdentifier,
 isSelfAwarenessQuery,
 buildRuntimeSnapshot,
 buildRuntimeAwarenessNote
};
