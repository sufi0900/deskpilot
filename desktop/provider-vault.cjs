const fs=require('node:fs');
const path=require('node:path');

const PROVIDER_PRESETS={
 gemini:{
  id:'gemini',
  name:'Google Gemini',
  category:'cloud',
  protocol:'gemini',
  badge:'Free tier available',
  keyUrl:'https://aistudio.google.com/apikey',
  keyPlaceholder:'AIzaSy...',
  baseUrl:'https://generativelanguage.googleapis.com/v1beta',
  defaultModel:'gemini-2.5-flash',
  models:[
   {id:'gemini-2.5-flash',label:'gemini-2.5-flash (Fast & Balanced · Free Tier)'},
   {id:'gemini-2.5-flash-lite',label:'gemini-2.5-flash-lite (Ultra-Fast Lite)'},
   {id:'gemini-2.5-pro',label:'gemini-2.5-pro (Deep Reasoning & Coding)'},
   {id:'gemini-2.0-flash',label:'gemini-2.0-flash (Standard Multimodal)'},
   {id:'gemini-flash-latest',label:'gemini-flash-latest (Auto-Updated Latest Flash)'}
  ]
 },
 groq:{
  id:'groq',
  name:'Groq Cloud',
  category:'cloud',
  protocol:'openai',
  badge:'Free tier · Ultra-fast',
  keyUrl:'https://console.groq.com/keys',
  keyPlaceholder:'gsk_...',
  baseUrl:'https://api.groq.com/openai/v1',
  defaultModel:'llama-3.3-70b-versatile',
  models:[
   {id:'llama-3.3-70b-versatile',label:'llama-3.3-70b-versatile (Flagship Open Model)'},
   {id:'llama-3.1-8b-instant',label:'llama-3.1-8b-instant (Instant Low-Latency)'},
   {id:'openai/gpt-oss-20b',label:'openai/gpt-oss-20b (Fast Reasoning)'},
   {id:'qwen/qwen3-32b',label:'qwen/qwen3-32b (Strong Coding & Logic)'}
  ]
 },
 openrouter:{
  id:'openrouter',
  name:'OpenRouter',
  category:'cloud',
  protocol:'openai',
  badge:'300+ models · Free tier',
  keyUrl:'https://openrouter.ai/keys',
  keyPlaceholder:'sk-or-v1-...',
  baseUrl:'https://openrouter.ai/api/v1',
  defaultModel:'meta-llama/llama-3.3-70b-instruct:free',
  models:[
   {id:'meta-llama/llama-3.3-70b-instruct:free',label:'Llama 3.3 70B Instruct (Free)'},
   {id:'deepseek/deepseek-chat-v3-0324:free',label:'DeepSeek V3 (Free)'},
   {id:'google/gemini-2.5-flash',label:'Google Gemini 2.5 Flash'},
   {id:'anthropic/claude-3.7-sonnet',label:'Anthropic Claude 3.7 Sonnet'},
   {id:'openai/gpt-4o-mini',label:'OpenAI GPT-4o Mini'}
  ]
 },
 openai:{
  id:'openai',
  name:'OpenAI API',
  category:'cloud',
  protocol:'openai',
  badge:'Pay-as-you-go API',
  keyUrl:'https://platform.openai.com/api-keys',
  keyPlaceholder:'sk-proj-...',
  baseUrl:'https://api.openai.com/v1',
  defaultModel:'gpt-4.1-mini',
  models:[
   {id:'gpt-4.1-mini',label:'gpt-4.1-mini (Fast & Cost-Effective)'},
   {id:'gpt-4.1',label:'gpt-4.1 (Flagship Coding & Reasoning)'},
   {id:'gpt-4o',label:'gpt-4o (Multimodal Standard)'},
   {id:'gpt-4o-mini',label:'gpt-4o-mini (Lightweight)'},
   {id:'o3-mini',label:'o3-mini (Reasoning)'}
  ]
 },
 anthropic:{
  id:'anthropic',
  name:'Anthropic Claude',
  category:'cloud',
  protocol:'anthropic',
  badge:'Claude API key',
  keyUrl:'https://console.anthropic.com/settings/keys',
  keyPlaceholder:'sk-ant-api03-...',
  baseUrl:'https://api.anthropic.com/v1',
  defaultModel:'claude-sonnet-4-5',
  models:[
   {id:'claude-sonnet-4-5',label:'claude-sonnet-4-5 (Balanced Flagship)'},
   {id:'claude-3-7-sonnet-latest',label:'claude-3-7-sonnet-latest (Reasoning & Coding)'},
   {id:'claude-3-5-haiku-latest',label:'claude-3-5-haiku-latest (Fast & Lightweight)'}
  ]
 },
 deepseek:{
  id:'deepseek',
  name:'DeepSeek API',
  category:'cloud',
  protocol:'openai',
  badge:'Low-cost frontier',
  keyUrl:'https://platform.deepseek.com/api_keys',
  keyPlaceholder:'sk-...',
  baseUrl:'https://api.deepseek.com/v1',
  defaultModel:'deepseek-chat',
  models:[
   {id:'deepseek-chat',label:'deepseek-chat (DeepSeek V3)'},
   {id:'deepseek-reasoner',label:'deepseek-reasoner (DeepSeek R1)'}
  ]
 },
 mistral:{
  id:'mistral',
  name:'Mistral AI',
  category:'cloud',
  protocol:'openai',
  badge:'European cloud',
  keyUrl:'https://console.mistral.ai/api-keys',
  keyPlaceholder:'Mistral API key...',
  baseUrl:'https://api.mistral.ai/v1',
  defaultModel:'mistral-small-latest',
  models:[
   {id:'mistral-small-latest',label:'mistral-small-latest (Fast & Efficient)'},
   {id:'mistral-large-latest',label:'mistral-large-latest (Flagship)'},
   {id:'codestral-latest',label:'codestral-latest (Coding Specialist)'}
  ]
 },
 xai:{
  id:'xai',
  name:'xAI (Grok)',
  category:'cloud',
  protocol:'openai',
  badge:'Grok API',
  keyUrl:'https://console.x.ai/',
  keyPlaceholder:'xai-...',
  baseUrl:'https://api.x.ai/v1',
  defaultModel:'grok-3-mini',
  models:[
   {id:'grok-3-mini',label:'grok-3-mini (Fast Reasoning)'},
   {id:'grok-3',label:'grok-3 (Flagship)'}
  ]
 },
 custom:{
  id:'custom',
  name:'Custom OpenAI-Compatible API',
  category:'cloud',
  protocol:'openai',
  badge:'Any compatible URL',
  keyUrl:'',
  keyPlaceholder:'Optional or provider API key',
  baseUrl:'https://api.together.xyz/v1',
  defaultModel:'meta-llama/Llama-3.3-70B-Instruct-Turbo',
  models:[]
 },
 ollama:{
  id:'ollama',
  name:'Local Ollama',
  category:'local',
  protocol:'ollama',
  badge:'100% Private · Offline',
  keyUrl:'https://ollama.com/download',
  keyPlaceholder:'',
  baseUrl:'http://127.0.0.1:11434',
  defaultModel:'qwen3:8b',
  models:[]
 },
 lmstudio:{
  id:'lmstudio',
  name:'LM Studio / Local OpenAI Server',
  category:'local',
  protocol:'openai',
  badge:'100% Private · Offline',
  keyUrl:'https://lmstudio.ai/',
  keyPlaceholder:'Optional local token (lm-studio)',
  baseUrl:'http://127.0.0.1:1234/v1',
  defaultModel:'local-model',
  models:[]
 }
};

const ALL_PROVIDER_IDS=Object.freeze(['auto','chatgpt',...Object.keys(PROVIDER_PRESETS)]);
const CLOUD_API_PROVIDERS=Object.freeze(['gemini','openai','anthropic','groq','openrouter','deepseek','mistral','xai','custom']);
const LOCAL_PROVIDERS=Object.freeze(['ollama','lmstudio']);

const AUTO_TIER_OPTIONS=Object.freeze([
 {id:'auto:balanced',tier:'balanced',label:'✦ Auto · Balanced (Recommended)'},
 {id:'auto:best',tier:'best',label:'✦ Auto · Latest Flagship (Best Quality)'},
 {id:'auto:fast',tier:'fast',label:'✦ Auto · Fast & Lightweight (Lowest Cost)'}
]);

const NON_CHAT_MODEL_RE=/(?:embed|embedding|whisper|tts|speech|dall-e|imagen|veo|moderation|realtime|transcribe|rerank|aqa|babbage|davinci|omni-moderation|sora|lyria|chirp|vision-preview-old)/i;

function isChatModelId(providerId='',modelId=''){
 const id=String(modelId||'').trim();
 if(!id||id.length>160)return false;
 if(NON_CHAT_MODEL_RE.test(id))return false;
 if(providerId==='gemini'&&!/^gemini-/i.test(id))return false;
 if(providerId==='openai'&&!/^(?:gpt-|o[1-9]|chatgpt-)/i.test(id))return false;
 if(providerId==='anthropic'&&!/^claude-/i.test(id))return false;
 return true;
}

function versionWeight(id=''){
 const nums=[...String(id).matchAll(/(\d+)(?:\.(\d+))?/g)].map(m=>Number(m[1])+(m[2]?Number(m[2])/10:0));
 const reasonable=nums.filter(n=>n>0&&n<100);
 return reasonable.length?Math.max(...reasonable):0;
}

function rankModelsForTier(providerId='',modelIds=[],tier='balanced'){
 const unique=[...new Set((Array.isArray(modelIds)?modelIds:[]).map(x=>typeof x==='string'?x:x?.id).filter(Boolean))];
 if(!unique.length){
  return PROVIDER_PRESETS[providerId]?.defaultModel||'';
 }
 const scored=unique.map(id=>{
  const low=id.toLowerCase();
  const ver=versionWeight(low);
  const isLite=/(?:^|[-_/:])(?:lite|mini|nano|haiku|instant|8b|7b|4b|3b|2b|1b|small|flash-lite|free)(?:$|[-_/:])/.test(low)||low.endsWith(':free');
  const isFlagship=/(?:^|[-_/:])(?:pro|opus|sonnet-4|sonnet-3\.7|gpt-5|gpt-4\.1(?!-mini|-nano)|gpt-4o(?!-mini)|o3(?!-mini)|o4|reasoner|large|70b|72b|405b|grok-3(?!-mini)|grok-4)(?:$|[-_/:])/.test(low);
  const isBalanced=/(?:^|[-_/:])(?:flash(?!-lite)|sonnet|gpt-4\.1-mini|gpt-4o-mini|deepseek-chat|small|32b|27b|20b|14b|12b|9b|8b-instruct|grok-3-mini)(?:$|[-_/:])/.test(low);
  const isPreview=/(?:^|[-_/:])(?:preview|exp|experimental|beta|test)(?:$|[-_/:])/.test(low);
  let score=ver*10-(isPreview?2:0);
  if(tier==='best'){
   score+=(isFlagship?60:0)+(isBalanced?20:0)-(isLite?25:0);
  }else if(tier==='fast'){
   score+=(isLite?60:0)+((/(?:^|[-_/:])(?:flash-lite|lite|haiku|instant|nano|mini|free)(?:$|[-_/:])/.test(low)||low.endsWith(':free'))?20:0)-(isFlagship?20:0);
  }else{
   score+=(isBalanced?60:0)+(!isLite&&!isFlagship?15:0)+(isFlagship?10:0)-(isLite?5:0);
  }
  return {id,score};
 });
 scored.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
 return scored[0].id;
}

function parseAutoTier(model=''){
 const s=String(model||'').trim().toLowerCase();
 if(s==='auto'||s==='auto:balanced')return 'balanced';
 if(s==='auto:best')return 'best';
 if(s==='auto:fast')return 'fast';
 return null;
}

function detectProviderFromKey(rawKey=''){
 const key=String(rawKey||'').trim();
 if(!key)return null;
 if(/^AIza[0-9A-Za-z_-]{20,}$/.test(key))return {provider:'gemini',confidence:'high',label:'Google Gemini API key'};
 if(/^sk-ant-[0-9A-Za-z_-]{20,}$/.test(key))return {provider:'anthropic',confidence:'high',label:'Anthropic Claude API key'};
 if(/^gsk_[0-9A-Za-z_-]{20,}$/.test(key))return {provider:'groq',confidence:'high',label:'Groq Cloud API key'};
 if(/^sk-or-v1-[0-9A-Za-z_-]{20,}$/.test(key)||/^sk-or-[0-9A-Za-z_-]{20,}$/.test(key))return {provider:'openrouter',confidence:'high',label:'OpenRouter API key'};
 if(/^xai-[0-9A-Za-z_-]{20,}$/.test(key))return {provider:'xai',confidence:'high',label:'xAI (Grok) API key'};
 if(/^sk-proj-[0-9A-Za-z_-]{20,}$/.test(key)||/^sk-svcacct-[0-9A-Za-z_-]{20,}$/.test(key))return {provider:'openai',confidence:'high',label:'OpenAI API key'};
 if(/^sk-[0-9A-Za-z_-]{24,}$/.test(key))return {provider:'openai',confidence:'medium',label:'OpenAI / DeepSeek compatible API key'};
 return null;
}

function maskApiKey(rawKey=''){
 const k=String(rawKey||'').trim();
 if(!k)return '';
 if(k.length<=8)return '••••'+k.slice(-2);
 const prefix=k.startsWith('sk-ant-')?'sk-ant-':k.startsWith('sk-or-')?'sk-or-':k.startsWith('sk-proj-')?'sk-proj-':k.slice(0,4);
 return `${prefix}••••${k.slice(-4)}`;
}

function normalizeBaseUrl(rawUrl='',fallback=''){
 const s=String(rawUrl||fallback||'').trim().replace(/\/+$/,'');
 if(!s)return '';
 let u;
 try{u=new URL(s);}catch{throw Error('Enter a valid http:// or https:// base URL.');}
 if(!['http:','https:'].includes(u.protocol))throw Error('Base URL must start with http:// or https://.');
 return u.href.replace(/\/+$/,'');
}

class ProviderVault{
 constructor({root,safeStorage,geminiStore=null,groqProvider=null,fetchImpl=fetch}={}){
  this.root=root;
  this.safeStorage=safeStorage;
  this.geminiStore=geminiStore;
  this.groqProvider=groqProvider;
  this.fetchImpl=fetchImpl;
  this.secretsFile=path.join(root,'providers-vault.enc');
  this.configFile=path.join(root,'providers-config.json');
  this.keys={};
  this.config={
   setupCompleted:false,
   defaultProvider:'auto',
   providers:{}
  };
  this._load();
 }

 _load(){
  try{
   if(fs.existsSync(this.configFile)){
    const raw=JSON.parse(fs.readFileSync(this.configFile,'utf8'));
    if(raw&&typeof raw==='object'){
     this.config={
      setupCompleted:Boolean(raw.setupCompleted),
      defaultProvider:typeof raw.defaultProvider==='string'?raw.defaultProvider:'auto',
      providers:raw.providers&&typeof raw.providers==='object'?raw.providers:{}
     };
    }
   }
  }catch{}
  try{
   if(fs.existsSync(this.secretsFile)&&this.safeStorage?.isEncryptionAvailable?.()){
    const decoded=JSON.parse(this.safeStorage.decryptString(fs.readFileSync(this.secretsFile)));
    if(decoded&&typeof decoded==='object')this.keys=decoded;
   }
  }catch{}
 }

 _saveConfig(){
  fs.mkdirSync(this.root,{recursive:true});
  const tmp=this.configFile+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(this.config,null,2),'utf8');
  fs.renameSync(tmp,this.configFile);
 }

 _saveSecrets(){
  if(!this.safeStorage?.isEncryptionAvailable?.())return false;
  fs.mkdirSync(this.root,{recursive:true});
  const tmp=this.secretsFile+'.tmp';
  fs.writeFileSync(tmp,this.safeStorage.encryptString(JSON.stringify(this.keys)));
  fs.renameSync(tmp,this.secretsFile);
  return true;
 }

 getKey(providerId){
  const id=String(providerId||'').toLowerCase();
  if(id==='gemini'){
   return (this.geminiStore&&this.geminiStore.key)||this.keys.gemini||'';
  }
  if(id==='groq'){
   return (this.groqProvider&&this.groqProvider.key)||this.keys.groq||'';
  }
  return this.keys[id]||'';
 }

 getProviderConfig(providerId){
  const id=String(providerId||'').toLowerCase();
  const preset=PROVIDER_PRESETS[id];
  if(!preset)return null;
  const saved=this.config.providers?.[id]||{};
  return {
   id,
   name:preset.name,
   category:preset.category,
   protocol:preset.protocol,
   baseUrl:saved.baseUrl||preset.baseUrl,
   model:saved.model||preset.defaultModel,
   enabled:saved.enabled!==false,
   key:this.getKey(id)
  };
 }

 isConfigured(providerId){
  const id=String(providerId||'').toLowerCase();
  if(id==='gemini'||id==='groq'||id==='openai'||id==='anthropic'||id==='openrouter'||id==='deepseek'||id==='mistral'||id==='xai'){
   return Boolean(this.getKey(id));
  }
  if(id==='custom'){
   const saved=this.config.providers?.custom;
   return Boolean(saved?.baseUrl&&saved?.model);
  }
  if(id==='lmstudio'){
   const saved=this.config.providers?.lmstudio;
   return Boolean(saved?.configured&&saved?.baseUrl);
  }
  if(id==='ollama'){
   const saved=this.config.providers?.ollama;
   return Boolean(saved?.configured);
  }
  return false;
 }

 save({provider,key,model,baseUrl,remember=true,setAsDefault=false,markSetupComplete=false,cachedModels=null}={}){
  const id=String(provider||'').toLowerCase();
  const preset=PROVIDER_PRESETS[id];
  if(!preset)throw Error('Unsupported provider: '+provider);
  const trimmedKey=typeof key==='string'?key.trim():'';
  if(trimmedKey){
   if(trimmedKey.length<6||trimmedKey.length>512||/\s/.test(trimmedKey))throw Error('Enter a valid API key without spaces.');
   if(id==='gemini'&&this.geminiStore){
    this.geminiStore.save({key:trimmedKey,remember:remember!==false,model:this.geminiStore.model});
   }else if(id==='groq'&&this.groqProvider){
    this.groqProvider.save({key:trimmedKey,remember:remember!==false});
   }else{
    this.keys[id]=trimmedKey;
    if(remember!==false)this._saveSecrets();
   }
  }else if(id!=='ollama'&&id!=='lmstudio'&&id!=='custom'&&!this.getKey(id)){
   throw Error(`Enter your ${preset.name} API key first.`);
  }
  const prev=this.config.providers[id]||{};
  const nextBase=baseUrl!==undefined?normalizeBaseUrl(baseUrl,preset.baseUrl):(prev.baseUrl||preset.baseUrl);
  const nextModel=typeof model==='string'&&model.trim()?model.trim().slice(0,160):(prev.model||preset.defaultModel);
  if(id==='custom'&&(!nextBase||!nextModel))throw Error('Custom API requires both a Base URL and a Model ID.');
  const cleanCached=Array.isArray(cachedModels)?cachedModels.slice(0,120).map(m=>typeof m==='string'?{id:m,label:m}:{id:String(m.id||'').trim(),label:String(m.label||m.id||'').trim()}).filter(m=>m.id):prev.cachedModels;
  this.config.providers[id]={
   ...prev,
   baseUrl:nextBase,
   model:nextModel,
   ...(trimmedKey?{keyHint:maskApiKey(trimmedKey)}:{}),
   ...(Array.isArray(cleanCached)?{cachedModels:cleanCached,modelsFetchedAt:Array.isArray(cachedModels)?new Date().toISOString():prev.modelsFetchedAt}:{}),
   configured:true,
   updatedAt:new Date().toISOString()
  };
  if(setAsDefault)this.config.defaultProvider=id;
  if(markSetupComplete)this.config.setupCompleted=true;
  this._saveConfig();
  return this.statusSync();
 }

 addCustomModel({provider,modelId}={}){
  const id=String(provider||'').toLowerCase();
  if(!PROVIDER_PRESETS[id])throw Error('Unsupported provider: '+provider);
  const clean=String(modelId||'').trim();
  if(!clean||clean.length>160||/\s/.test(clean)||clean.includes('://'))throw Error('Enter a valid model ID without spaces.');
  const prev=this.config.providers[id]||{};
  const existing=Array.isArray(prev.customModels)?prev.customModels:[];
  const nextCustom=[...new Set([clean,...existing])].slice(0,40);
  this.config.providers[id]={...prev,customModels:nextCustom,model:clean,updatedAt:new Date().toISOString()};
  this._saveConfig();
  return this.statusSync();
 }

 removeCustomModel({provider,modelId}={}){
  const id=String(provider||'').toLowerCase();
  if(!PROVIDER_PRESETS[id])throw Error('Unsupported provider: '+provider);
  const prev=this.config.providers[id]||{};
  const nextCustom=(Array.isArray(prev.customModels)?prev.customModels:[]).filter(m=>m!==modelId);
  this.config.providers[id]={...prev,customModels:nextCustom,updatedAt:new Date().toISOString()};
  this._saveConfig();
  return this.statusSync();
 }

 async fetchLiveModels({provider,key,baseUrl}={}){
  const id=String(provider||'').toLowerCase();
  const preset=PROVIDER_PRESETS[id];
  if(!preset)throw Error('Unsupported provider: '+provider);
  const cfg=this.getProviderConfig(id);
  const effectiveKey=(typeof key==='string'&&key.trim())?key.trim():cfg.key;
  const effectiveBase=baseUrl?normalizeBaseUrl(baseUrl,preset.baseUrl):cfg.baseUrl;
  let fetched=[];
  if(preset.protocol==='ollama'){
   const r=await this.fetchImpl(effectiveBase+'/api/tags',{method:'GET',signal:AbortSignal.timeout(8000)});
   if(!r.ok)throw Error(`Ollama returned HTTP ${r.status} when listing models.`);
   const d=await r.json();
   fetched=(Array.isArray(d?.models)?d.models:[])
    .map(m=>String(m?.name||m?.model||'').trim())
    .filter(m=>m&&!/embed/i.test(m))
    .map(m=>({id:m,label:m}));
  }else if(preset.protocol==='gemini'){
   if(!effectiveKey)throw Error('Enter your Google Gemini API key to fetch available models.');
   const r=await this.fetchImpl(`${effectiveBase}/models?pageSize=100`,{
    method:'GET',
    headers:{'x-goog-api-key':effectiveKey},
    signal:AbortSignal.timeout(12000)
   });
   if(!r.ok)throw Error(`Google Gemini returned HTTP ${r.status} while listing models. Check your API key.`);
   const d=await r.json();
   const raw=Array.isArray(d?.models)?d.models:[];
   fetched=raw
    .filter(m=>Array.isArray(m?.supportedGenerationMethods)&&m.supportedGenerationMethods.includes('generateContent'))
    .map(m=>{
     const cleanId=String(m.name||'').replace(/^models\//,'').trim();
     const disp=String(m.displayName||cleanId).trim();
     return {id:cleanId,label:disp&&disp!==cleanId?`${cleanId} (${disp})`:cleanId};
    })
    .filter(m=>isChatModelId('gemini',m.id));
  }else if(preset.protocol==='anthropic'){
   if(!effectiveKey)throw Error('Enter your Anthropic API key to fetch available models.');
   const r=await this.fetchImpl(`${effectiveBase}/models?limit=100`,{
    method:'GET',
    headers:{'x-api-key':effectiveKey,'anthropic-version':'2023-06-01'},
    signal:AbortSignal.timeout(12000)
   });
   if(!r.ok)throw Error(`Anthropic returned HTTP ${r.status} while listing models. Check your API key.`);
   const d=await r.json();
   fetched=(Array.isArray(d?.data)?d.data:[])
    .map(m=>({id:String(m?.id||'').trim(),label:m?.display_name?`${m.id} (${m.display_name})`:String(m?.id||'').trim()}))
    .filter(m=>isChatModelId('anthropic',m.id));
  }else{
   const headers={};
   if(effectiveKey)headers.Authorization='Bearer '+effectiveKey;
   if(id==='openrouter'){
    headers['HTTP-Referer']='https://github.com/sufi0900/deskpilot';
    headers['X-Title']='DeskPilot';
   }
   const r=await this.fetchImpl(`${effectiveBase}/models`,{method:'GET',headers,signal:AbortSignal.timeout(12000)});
   if(!r.ok)throw Error(`${preset.name} returned HTTP ${r.status} while listing models. Check your API key or Base URL.`);
   const d=await r.json();
   const raw=Array.isArray(d?.data)?d.data:(Array.isArray(d?.models)?d.models:[]);
   fetched=raw
    .map(m=>{
     const cleanId=String(m?.id||m?.name||'').trim();
     const disp=String(m?.name||m?.display_name||'').trim();
     return {id:cleanId,label:disp&&disp!==cleanId&&disp.length<60?`${cleanId} (${disp})`:cleanId};
    })
    .filter(m=>isChatModelId(id,m.id));
  }

  // Deduplicate and sort newest/recommended first
  const seen=new Set();
  const deduped=[];
  for(const m of fetched){
   if(!m.id||seen.has(m.id))continue;
   seen.add(m.id);
   deduped.push(m);
  }
  const best=rankModelsForTier(id,deduped,'best');
  const balanced=rankModelsForTier(id,deduped,'balanced');
  const fast=rankModelsForTier(id,deduped,'fast');
  const topIds=new Set([balanced,best,fast].filter(Boolean));
  deduped.sort((a,b)=>{
   const aTop=topIds.has(a.id)?0:1,bTop=topIds.has(b.id)?0:1;
   if(aTop!==bTop)return aTop-bTop;
   return versionWeight(b.id)-versionWeight(a.id)||a.id.localeCompare(b.id);
  });

  const savedPrev=this.config.providers[id]||{};
  if(deduped.length){
   this.config.providers[id]={
    ...savedPrev,
    cachedModels:deduped.slice(0,120),
    modelsFetchedAt:new Date().toISOString()
   };
   this._saveConfig();
  }
  const customModels=(Array.isArray(savedPrev.customModels)?savedPrev.customModels:[]).map(m=>({id:m,label:`${m} (Custom)`}));
  return {
   provider:id,
   source:deduped.length?'live':'preset',
   fetchedAt:new Date().toISOString(),
   count:deduped.length,
   recommended:{best,balanced,fast},
   models:[...AUTO_TIER_OPTIONS,...customModels,...(deduped.length?deduped:preset.models)]
  };
 }

 getMergedModelList(providerId){
  const id=String(providerId||'').toLowerCase();
  const preset=PROVIDER_PRESETS[id];
  if(!preset)return [];
  const saved=this.config.providers?.[id]||{};
  const custom=(Array.isArray(saved.customModels)?saved.customModels:[]).map(m=>({id:m,label:`${m} (Custom)`}));
  const live=Array.isArray(saved.cachedModels)&&saved.cachedModels.length?saved.cachedModels:preset.models;
  const seen=new Set();
  const out=[];
  for(const item of [...AUTO_TIER_OPTIONS,...custom,...live]){
   if(!item?.id||seen.has(item.id))continue;
   seen.add(item.id);
   out.push(item);
  }
  return out;
 }

 async resolveModelForExecution(providerId,requestedModel=''){
  const id=String(providerId||'').toLowerCase();
  const preset=PROVIDER_PRESETS[id];
  if(!preset)return requestedModel;
  const saved=this.config.providers?.[id]||{};
  const raw=String(requestedModel||saved.model||'auto:balanced').trim();
  const tier=parseAutoTier(raw);
  if(!tier)return raw;
  let pool=Array.isArray(saved.cachedModels)&&saved.cachedModels.length?saved.cachedModels:[];
  if(!pool.length&&(this.getKey(id)||id==='ollama'||id==='lmstudio')){
   try{
    const liveRes=await this.fetchLiveModels({provider:id});
    pool=liveRes.models.filter(m=>!parseAutoTier(m.id));
   }catch{}
  }
  if(!pool.length)pool=preset.models||[];
  return rankModelsForTier(id,pool,tier)||preset.defaultModel;
 }

 clear({provider}={}){
  const id=String(provider||'').toLowerCase();
  if(!PROVIDER_PRESETS[id])throw Error('Unsupported provider: '+provider);
  if(id==='gemini'&&this.geminiStore){
   this.geminiStore.clear();
  }else if(id==='groq'&&this.groqProvider){
   this.groqProvider.clear();
  }
  delete this.keys[id];
  this._saveSecrets();
  if(this.config.providers[id]){
   delete this.config.providers[id].configured;
   delete this.config.providers[id].keyHint;
   if(id==='custom')delete this.config.providers[id];
  }
  if(this.config.defaultProvider===id)this.config.defaultProvider='auto';
  this._saveConfig();
  return this.statusSync();
 }

 setDefaultProvider(providerId='auto'){
  const id=String(providerId||'auto').toLowerCase();
  if(!ALL_PROVIDER_IDS.includes(id))throw Error('Unsupported default provider.');
  this.config.defaultProvider=id;
  this._saveConfig();
  return this.statusSync();
 }

 completeSetup(completed=true){
  this.config.setupCompleted=Boolean(completed);
  this._saveConfig();
  return this.statusSync();
 }

 getConfiguredCloudOrder(){
  const order=[];
  const pref=this.config.defaultProvider;
  if(pref&&pref!=='auto'&&CLOUD_API_PROVIDERS.includes(pref)&&this.isConfigured(pref)){
   order.push(pref);
  }
  for(const id of CLOUD_API_PROVIDERS){
   if(!order.includes(id)&&this.isConfigured(id))order.push(id);
  }
  return order;
 }

 getDefaultsMap(){
  const out={};
  for(const id of Object.keys(PROVIDER_PRESETS)){
   const cfg=this.getProviderConfig(id);
   if(cfg?.model)out[id]=cfg.model;
  }
  return out;
 }

 statusSync(){
  const providers={};
  let anyCloud=false;
  for(const [id,preset] of Object.entries(PROVIDER_PRESETS)){
   const cfg=this.getProviderConfig(id);
   const configured=this.isConfigured(id);
   const savedMeta=this.config.providers?.[id]||{};
   const liveHint=cfg.key?maskApiKey(cfg.key):(savedMeta.keyHint||'');
   if(preset.category==='cloud'&&configured)anyCloud=true;
   providers[id]={
    id,
    name:preset.name,
    category:preset.category,
    protocol:preset.protocol,
    badge:preset.badge,
    keyUrl:preset.keyUrl,
    keyPlaceholder:preset.keyPlaceholder,
    configured,
    keyHint:liveHint,
    updatedAt:savedMeta.updatedAt||null,
    modelsFetchedAt:savedMeta.modelsFetchedAt||null,
    liveModelsCount:Array.isArray(savedMeta.cachedModels)?savedMeta.cachedModels.length:0,
    customModels:Array.isArray(savedMeta.customModels)?savedMeta.customModels:[],
    baseUrl:cfg.baseUrl,
    model:cfg.model,
    defaultModel:preset.defaultModel,
    models:this.getMergedModelList(id)
   };
  }
  return {
   setupCompleted:Boolean(this.config.setupCompleted),
   defaultProvider:this.config.defaultProvider||'auto',
   encryptionAvailable:Boolean(this.safeStorage?.isEncryptionAvailable?.()),
   hasAnyCloudKey:anyCloud,
   providers
  };
 }

 async detectLocal({ollamaUrl,lmstudioUrl}={}){
  const oBase=normalizeBaseUrl(ollamaUrl||this.getProviderConfig('ollama')?.baseUrl||'http://127.0.0.1:11434');
  const lBase=normalizeBaseUrl(lmstudioUrl||this.getProviderConfig('lmstudio')?.baseUrl||'http://127.0.0.1:1234/v1');
  const [ollamaRes,lmRes]=await Promise.all([
   (async()=>{
    try{
     const r=await this.fetchImpl(oBase+'/api/tags',{method:'GET',signal:AbortSignal.timeout(2500)});
     if(!r.ok)return {online:false,baseUrl:oBase,models:[]};
     const d=await r.json();
     const models=(Array.isArray(d?.models)?d.models:[])
      .map(m=>String(m?.name||m?.model||'').trim())
      .filter(id=>id&&!/embed/i.test(id));
     return {online:true,baseUrl:oBase,models};
    }catch{
     return {online:false,baseUrl:oBase,models:[]};
    }
   })(),
   (async()=>{
    try{
     const r=await this.fetchImpl(lBase+'/models',{method:'GET',signal:AbortSignal.timeout(2500)});
     if(!r.ok)return {online:false,baseUrl:lBase,models:[]};
     const d=await r.json();
     const models=(Array.isArray(d?.data)?d.data:[])
      .map(m=>String(m?.id||'').trim())
      .filter(id=>id&&!/embed/i.test(id));
     return {online:true,baseUrl:lBase,models};
    }catch{
     return {online:false,baseUrl:lBase,models:[]};
    }
   })()
  ]);
  return {ollama:ollamaRes,lmstudio:lmRes};
 }

 async testConnection({provider,key,model,baseUrl,chatgptStatusFn=null}={}){
  const id=String(provider||'').toLowerCase();
  if(id==='chatgpt'){
   const st=chatgptStatusFn?await chatgptStatusFn():{connected:false};
   if(!st?.connected)throw Error('ChatGPT Plus is not signed in yet.');
   return {ok:true,provider:'chatgpt',model:model||'auto',detail:'ChatGPT Plus OAuth connected.'};
  }
  const preset=PROVIDER_PRESETS[id];
  if(!preset)throw Error('Unsupported provider: '+provider);
  const cfg=this.getProviderConfig(id);
  const effectiveKey=(typeof key==='string'&&key.trim())?key.trim():cfg.key;
  const effectiveBase=baseUrl?normalizeBaseUrl(baseUrl,preset.baseUrl):cfg.baseUrl;
  const effectiveModelRaw=(typeof model==='string'&&model.trim())?model.trim():cfg.model;
  let effectiveModel=effectiveModelRaw;
  const tier=parseAutoTier(effectiveModelRaw);
  if(tier){
   try{
    const live=await this.fetchLiveModels({provider:id,key:effectiveKey,baseUrl:effectiveBase});
    effectiveModel=live.recommended?.[tier]||preset.defaultModel;
   }catch{
    effectiveModel=preset.defaultModel;
   }
  }
  const {ollamaAdapter,geminiAdapter,openaiCompatAdapter,anthropicAdapter}=require('./conversation-core/adapters.cjs');
  const signal=AbortSignal.timeout(25000);
  const pingMessages=[
   {role:'system',content:'Connection check only. Reply with the single word READY.'},
   {role:'user',content:'Reply READY.'}
  ];
  if(preset.protocol==='ollama'){
   const local=await this.detectLocal({ollamaUrl:effectiveBase});
   if(!local.ollama.online)throw Error(`Cannot connect to Ollama at ${effectiveBase}. Start Ollama and retry.`);
   const targetModel=effectiveModel||local.ollama.models[0];
   if(!targetModel)throw Error('Ollama is running, but no models are installed yet. Run: ollama pull llama3.2');
   if(local.ollama.models.length&&!local.ollama.models.includes(targetModel)){
    throw Error(`Model "${targetModel}" is not installed in Ollama. Installed: ${local.ollama.models.slice(0,4).join(', ')}`);
   }
   return {ok:true,provider:'ollama',model:targetModel,detail:`Connected to Ollama (${local.ollama.models.length} model${local.ollama.models.length===1?'':'s'} ready).`};
  }
  if(preset.protocol==='gemini'){
   if(!effectiveKey)throw Error('Paste your Google Gemini API key first.');
   const adapter=geminiAdapter({key:effectiveKey,fetchImpl:this.fetchImpl,ordinaryText:true,webSearch:false,strictModel:false});
   const res=await adapter.complete({model:effectiveModel,messages:pingMessages,signal});
   return {ok:true,provider:'gemini',model:res.reported_model_version||res.model||effectiveModel,detail:'Google Gemini API key verified!'};
  }
  if(preset.protocol==='anthropic'){
   if(!effectiveKey)throw Error('Paste your Anthropic Claude API key first.');
   const adapter=anthropicAdapter({key:effectiveKey,baseUrl:effectiveBase,fetchImpl:this.fetchImpl,ordinaryText:true});
   const res=await adapter.complete({model:effectiveModel,messages:pingMessages,signal});
   return {ok:true,provider:'anthropic',model:res.reported_model_version||res.model||effectiveModel,detail:'Anthropic Claude API key verified!'};
  }
  if(id==='lmstudio'){
   const local=await this.detectLocal({lmstudioUrl:effectiveBase});
   if(!local.lmstudio.online)throw Error(`Cannot connect to LM Studio / local server at ${effectiveBase}. Enable Local Server in LM Studio and retry.`);
   const targetModel=(effectiveModel&&effectiveModel!=='local-model')?effectiveModel:(local.lmstudio.models[0]||'local-model');
   return {ok:true,provider:'lmstudio',model:targetModel,detail:`Connected to local server (${local.lmstudio.models.length} model${local.lmstudio.models.length===1?'':'s'} detected).`};
  }
  if(!effectiveKey&&id!=='custom')throw Error(`Paste your ${preset.name} API key first.`);
  const adapter=openaiCompatAdapter({
   id,
   baseUrl:effectiveBase,
   key:effectiveKey,
   fetchImpl:this.fetchImpl,
   ordinaryText:true,
   extraHeaders:id==='openrouter'?{'HTTP-Referer':'https://github.com/sufi0900/deskpilot','X-Title':'DeskPilot'}:undefined
  });
  const res=await adapter.complete({model:effectiveModel,messages:pingMessages,signal});
  return {ok:true,provider:id,model:res.reported_model_version||res.model||effectiveModel,detail:`${preset.name} connection verified!`};
 }
}

module.exports={
 ProviderVault,
 PROVIDER_PRESETS,
 ALL_PROVIDER_IDS,
 CLOUD_API_PROVIDERS,
 LOCAL_PROVIDERS,
 AUTO_TIER_OPTIONS,
 detectProviderFromKey,
 maskApiKey,
 normalizeBaseUrl,
 isChatModelId,
 rankModelsForTier,
 parseAutoTier
};
