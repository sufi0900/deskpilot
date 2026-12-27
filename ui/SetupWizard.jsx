import React,{useEffect,useRef,useState} from 'react';

const AUTO_TIERS=[
 {id:'auto:balanced',label:'✦ Auto · Balanced (Recommended)'},
 {id:'auto:best',label:'✦ Auto · Latest Flagship (Best Quality)'},
 {id:'auto:fast',label:'✦ Auto · Fast & Lightweight (Lowest Cost)'}
];

const CLOUD_LIST=[
 {id:'gemini',name:'Google Gemini',badge:'Free tier',keyUrl:'https://aistudio.google.com/apikey',keyPlaceholder:'AIzaSy...',defaultModel:'auto:balanced',baseUrl:'https://generativelanguage.googleapis.com/v1beta',models:['gemini-2.5-flash','gemini-2.5-flash-lite','gemini-2.5-pro','gemini-2.0-flash']},
 {id:'groq',name:'Groq Cloud',badge:'Free · Ultra-fast',keyUrl:'https://console.groq.com/keys',keyPlaceholder:'gsk_...',defaultModel:'auto:balanced',baseUrl:'https://api.groq.com/openai/v1',models:['llama-3.3-70b-versatile','llama-3.1-8b-instant','openai/gpt-oss-20b','qwen/qwen3-32b']},
 {id:'openrouter',name:'OpenRouter',badge:'300+ models · Free',keyUrl:'https://openrouter.ai/keys',keyPlaceholder:'sk-or-v1-...',defaultModel:'auto:fast',baseUrl:'https://openrouter.ai/api/v1',models:['meta-llama/llama-3.3-70b-instruct:free','deepseek/deepseek-chat-v3-0324:free','google/gemini-2.5-flash','anthropic/claude-3.7-sonnet','openai/gpt-4o-mini']},
 {id:'openai',name:'OpenAI API',badge:'GPT-4.1 / 4o',keyUrl:'https://platform.openai.com/api-keys',keyPlaceholder:'sk-proj-...',defaultModel:'auto:balanced',baseUrl:'https://api.openai.com/v1',models:['gpt-4.1-mini','gpt-4.1','gpt-4o','gpt-4o-mini','o3-mini']},
 {id:'anthropic',name:'Anthropic Claude',badge:'Claude API',keyUrl:'https://console.anthropic.com/settings/keys',keyPlaceholder:'sk-ant-api03-...',defaultModel:'auto:balanced',baseUrl:'https://api.anthropic.com/v1',models:['claude-sonnet-4-5','claude-3-7-sonnet-latest','claude-3-5-haiku-latest']},
 {id:'deepseek',name:'DeepSeek',badge:'V3 / R1',keyUrl:'https://platform.deepseek.com/api_keys',keyPlaceholder:'sk-...',defaultModel:'auto:balanced',baseUrl:'https://api.deepseek.com/v1',models:['deepseek-chat','deepseek-reasoner']},
 {id:'mistral',name:'Mistral AI',badge:'Fast & EU',keyUrl:'https://console.mistral.ai/api-keys',keyPlaceholder:'Mistral API key...',defaultModel:'auto:balanced',baseUrl:'https://api.mistral.ai/v1',models:['mistral-small-latest','mistral-large-latest','codestral-latest']},
 {id:'xai',name:'xAI (Grok)',badge:'Grok 3',keyUrl:'https://console.x.ai/',keyPlaceholder:'xai-...',defaultModel:'auto:balanced',baseUrl:'https://api.x.ai/v1',models:['grok-3-mini','grok-3']},
 {id:'custom',name:'Custom OpenAI API',badge:'Any URL',keyUrl:'',keyPlaceholder:'API key (if required)',defaultModel:'auto:balanced',baseUrl:'https://api.together.xyz/v1',models:[]}
];

function detectFromKey(raw=''){
 const k=String(raw||'').trim();
 if(/^AIza[0-9A-Za-z_-]{20,}$/.test(k))return {id:'gemini',label:'Google Gemini API key'};
 if(/^sk-ant-[0-9A-Za-z_-]{20,}$/.test(k))return {id:'anthropic',label:'Anthropic Claude API key'};
 if(/^gsk_[0-9A-Za-z_-]{20,}$/.test(k))return {id:'groq',label:'Groq Cloud API key'};
 if(/^sk-or-[0-9A-Za-z_-]{20,}$/.test(k))return {id:'openrouter',label:'OpenRouter API key'};
 if(/^xai-[0-9A-Za-z_-]{20,}$/.test(k))return {id:'xai',label:'xAI (Grok) API key'};
 if(/^sk-proj-[0-9A-Za-z_-]{20,}$/.test(k)||/^sk-svcacct-[0-9A-Za-z_-]{20,}$/.test(k))return {id:'openai',label:'OpenAI API key'};
 return null;
}

export default function SetupWizard({call,initialPathway='cloud',initialProvider=null,promptMessage='',onComplete,onClose}){
 const startCloud=CLOUD_LIST.find(x=>x.id===initialProvider)||CLOUD_LIST[0];
 const [pathway,setPathway]=useState(initialPathway==='local'||['ollama','lmstudio'].includes(initialProvider)?'local':'cloud');
 const [provider,setProvider]=useState(startCloud.id);
 const [apiKey,setApiKey]=useState('');
 const [detectedNote,setDetectedNote]=useState('');
 const [model,setModel]=useState(startCloud.defaultModel);
 const [baseUrl,setBaseUrl]=useState(startCloud.baseUrl);
 const [remember,setRemember]=useState(true);
 const [liveModels,setLiveModels]=useState([]);
 const [liveSummary,setLiveSummary]=useState('');
 const [fetchingModels,setFetchingModels]=useState(false);

 const [localEngine,setLocalEngine]=useState(initialProvider==='lmstudio'?'lmstudio':'ollama');
 const [ollamaUrl,setOllamaUrl]=useState('http://127.0.0.1:11434');
 const [lmstudioUrl,setLmstudioUrl]=useState('http://127.0.0.1:1234/v1');
 const [localScan,setLocalScan]=useState(null);
 const [localModel,setLocalModel]=useState('auto:balanced');

 const [busy,setBusy]=useState(false);
 const [statusMsg,setStatusMsg]=useState('');
 const [error,setError]=useState('');
 const fetchTimer=useRef(null);

 const activeMeta=CLOUD_LIST.find(x=>x.id===provider)||CLOUD_LIST[0];

 function selectCloudProvider(id){
  const meta=CLOUD_LIST.find(x=>x.id===id)||CLOUD_LIST[0];
  setProvider(meta.id);
  setModel(meta.defaultModel);
  setBaseUrl(meta.baseUrl);
  setLiveModels([]);
  setLiveSummary('');
  setError('');
  setStatusMsg('');
 }

 async function fetchModelsNow(targetProv=provider,targetKey=apiKey,targetBase=baseUrl){
  const trimmedKey=String(targetKey||'').trim();
  if(!trimmedKey&&targetProv!=='custom')return;
  setFetchingModels(true);
  setError('');
  try{
   const res=await call('POST','/providers/fetch-models',{
    provider:targetProv,
    key:trimmedKey||undefined,
    baseUrl:String(targetBase||'').trim()||undefined
   });
   const onlyReal=(res?.models||[]).filter(m=>!String(m.id||'').startsWith('auto:'));
   setLiveModels(onlyReal);
   if(onlyReal.length){
    const rec=res?.recommended||{};
    setLiveSummary(`✓ Live-fetched ${onlyReal.length} available models (Balanced: ${rec.balanced||onlyReal[0].id} · Flagship: ${rec.best||onlyReal[0].id})`);
   }else{
    setLiveSummary('Connected, using Auto or custom model ID.');
   }
  }catch(e){
   setLiveSummary('');
   setError(e.message||String(e));
  }finally{
   setFetchingModels(false);
  }
 }

 function onKeyChange(val){
  setApiKey(val);
  setError('');
  clearTimeout(fetchTimer.current);
  let targetProv=provider;
  let targetBase=baseUrl;
  const hit=detectFromKey(val);
  if(hit){
   setDetectedNote(`Auto-detected ${hit.label}`);
   if(hit.id!==provider){
    const meta=CLOUD_LIST.find(x=>x.id===hit.id);
    if(meta){
     targetProv=meta.id;
     targetBase=meta.baseUrl;
     setProvider(meta.id);
     setModel(meta.defaultModel);
     setBaseUrl(meta.baseUrl);
     setLiveModels([]);
     setLiveSummary('');
    }
   }
  }else{
   setDetectedNote('');
  }
  const clean=String(val||'').trim();
  if(clean.length>=20){
   fetchTimer.current=setTimeout(()=>{fetchModelsNow(targetProv,clean,targetBase);},650);
  }
 }

 useEffect(()=>()=>clearTimeout(fetchTimer.current),[]);

 async function scanLocal(){
  setBusy(true);setError('');setStatusMsg('');
  try{
   const res=await call('POST','/providers/detect-local',{ollamaUrl,lmstudioUrl});
   setLocalScan(res);
   if(res?.ollama?.online&&res.ollama.models?.length){
    setLocalEngine('ollama');
    setLocalModel('auto:balanced');
    setStatusMsg(`Found Ollama running with ${res.ollama.models.length} installed model(s).`);
   }else if(res?.lmstudio?.online&&res.lmstudio.models?.length){
    setLocalEngine('lmstudio');
    setLocalModel('auto:balanced');
    setStatusMsg(`Found LM Studio / local server with ${res.lmstudio.models.length} model(s).`);
   }else{
    setStatusMsg('No local model server detected yet. Start Ollama or LM Studio and click Rescan.');
   }
  }catch(e){setError(e.message||String(e));}
  finally{setBusy(false);}
 }

 useEffect(()=>{if(pathway==='local'&&!localScan)scanLocal();},[pathway]);

 async function saveCloud(testFirst){
  setBusy(true);setError('');setStatusMsg('');
  try{
   const trimmedKey=apiKey.trim();
   if(!trimmedKey&&provider!=='custom')throw Error(`Paste your ${activeMeta.name} API key first.`);
   const chosen=model.trim()||'auto:balanced';
   if(testFirst){
    setStatusMsg(`Verifying ${activeMeta.name} connection…`);
    await call('POST','/providers/test',{provider,key:trimmedKey,model:chosen,baseUrl:baseUrl.trim()});
   }
   await call('POST','/providers/save',{
    provider,
    key:trimmedKey,
    model:chosen,
    baseUrl:baseUrl.trim(),
    remember,
    setAsDefault:true,
    markSetupComplete:true,
    cachedModels:liveModels.length?liveModels:undefined
   });
   const isKnown=AUTO_TIERS.some(t=>t.id===chosen)||liveModels.some(m=>m.id===chosen)||activeMeta.models.includes(chosen);
   if(!isKnown&&!chosen.startsWith('auto:')){
    await call('POST','/providers/custom-model',{provider,modelId:chosen});
   }
   onComplete?.({provider,model:chosen});
  }catch(e){
   setError(e.message||String(e));
   setStatusMsg('');
  }finally{
   setBusy(false);
  }
 }

 async function saveLocal(){
  setBusy(true);setError('');setStatusMsg('');
  try{
   const url=localEngine==='ollama'?ollamaUrl.trim():lmstudioUrl.trim();
   const chosenModel=localModel.trim()||'auto:balanced';
   setStatusMsg(`Checking ${localEngine==='ollama'?'Ollama':'LM Studio'} server…`);
   await call('POST','/providers/test',{provider:localEngine,baseUrl:url,model:chosenModel});
   await call('POST','/providers/save',{
    provider:localEngine,
    baseUrl:url,
    model:chosenModel,
    setAsDefault:true,
    markSetupComplete:true
   });
   onComplete?.({provider:localEngine,model:chosenModel});
  }catch(e){
   setError(e.message||String(e));
   setStatusMsg('');
  }finally{
   setBusy(false);
  }
 }

 async function closeModal(){
  try{await call('POST','/providers/complete-setup',{completed:true});}catch{}
  onClose?.();
 }

 const activeLocalModels=localEngine==='ollama'?(localScan?.ollama?.models||[]):(localScan?.lmstudio?.models||[]);
 const cloudDropdownModels=liveModels.length?liveModels:activeMeta.models.map(id=>({id,label:id}));
 const allDropdownIds=new Set([...AUTO_TIERS.map(t=>t.id),...cloudDropdownModels.map(m=>m.id)]);

 return <div className="setup-wizard-backdrop" role="dialog" aria-modal="true" aria-labelledby="setup-wizard-title" onKeyDown={e=>{if(e.key==='Escape'&&!busy)closeModal();}}>
  <div className="setup-wizard-modal">
   <header className="setup-wizard-header">
    <div>
     <span className="badge">CONNECT AI PROVIDER</span>
     <h2 id="setup-wizard-title">{initialProvider?`Update ${activeMeta.name}`:'Add an API Key or Local Model'}</h2>
     <p>{promptMessage||'Paste any Cloud API key to automatically fetch its live available models, or connect a Local AI model running privately on your PC.'}</p>
    </div>
    <button type="button" className="secondary compact-btn setup-close-btn" aria-label="Close" disabled={busy} onClick={closeModal}>✕</button>
   </header>

   <div className="setup-pathway-tabs" role="tablist" aria-label="AI connection pathway">
    <button type="button" role="tab" aria-selected={pathway==='cloud'} className={'setup-pathway-card'+(pathway==='cloud'?' is-active':'')} onClick={()=>{setPathway('cloud');setError('');setStatusMsg('');}}>
     <strong>☁️ Cloud API Key</strong>
     <small>Auto-fetches live models for Gemini (Free), Groq (Free), OpenRouter, OpenAI, Claude, DeepSeek, Mistral, xAI, or Custom URL</small>
    </button>
    <button type="button" role="tab" aria-selected={pathway==='local'} className={'setup-pathway-card'+(pathway==='local'?' is-active':'')} onClick={()=>{setPathway('local');setError('');setStatusMsg('');}}>
     <strong>🖥️ Local Model on PC</strong>
     <small>100% private &amp; offline with Ollama or LM Studio — no API key needed</small>
    </button>
   </div>

   {pathway==='cloud'?<div className="setup-wizard-body">
    <div className="setup-provider-pills" role="group" aria-label="Choose cloud provider">
     {CLOUD_LIST.map(p=><button key={p.id} type="button" className={'setup-provider-pill'+(provider===p.id?' selected':' secondary')} onClick={()=>selectCloudProvider(p.id)}>
      <span>{p.name}</span>
      <small>{p.badge}</small>
     </button>)}
    </div>

    <div className="setup-form-grid">
     <label>
      <span>{activeMeta.name} API Key {activeMeta.keyUrl&&<a className="setup-inline-link" href={activeMeta.keyUrl} target="_blank" rel="noopener noreferrer">Get API key ↗</a>}</span>
      <div className="key-input-with-btn">
       <input type="password" autoComplete="off" autoFocus disabled={busy} value={apiKey} onChange={e=>onKeyChange(e.target.value)} placeholder={activeMeta.keyPlaceholder}/>
       <button type="button" className="secondary compact-btn" disabled={busy||fetchingModels||(!apiKey.trim()&&provider!=='custom')} onClick={()=>fetchModelsNow()}>{fetchingModels?'Fetching…':'↻ Fetch Live Models'}</button>
      </div>
      {detectedNote&&<small className="setup-detected-pill">✓ {detectedNote}</small>}
      {liveSummary&&<small className="setup-detected-pill">{liveSummary}</small>}
      {!detectedNote&&!liveSummary&&<small>Paste any API key — DeskPilot auto-detects the provider and fetches live available models directly from your key.</small>}
     </label>

     {provider==='custom'&&<label>
      <span>OpenAI-Compatible Base URL</span>
      <input type="text" disabled={busy} value={baseUrl} onChange={e=>setBaseUrl(e.target.value)} placeholder="https://api.together.xyz/v1"/>
     </label>}

     <div className="setup-two-col">
      <label>
       <span>Model Selection ({liveModels.length?`${liveModels.length} Live Models`:'Auto + Presets'})</span>
       <select disabled={busy} value={allDropdownIds.has(model)?model:''} onChange={e=>{if(e.target.value)setModel(e.target.value);}}>
        <optgroup label="Smart Auto (Never breaks on version updates)">
         {AUTO_TIERS.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
        </optgroup>
        <optgroup label={liveModels.length?'Live Models Available on Your Key':'Fallback Presets'}>
         {cloudDropdownModels.map(m=><option key={m.id} value={m.id}>{m.label||m.id}</option>)}
        </optgroup>
        {!allDropdownIds.has(model)&&<option value="">Custom manual model ID…</option>}
       </select>
      </label>
      <label>
       <span>Or Enter Any Custom Model ID</span>
       <input type="text" disabled={busy} value={model} onChange={e=>setModel(e.target.value)} placeholder="auto:balanced or exact model ID"/>
      </label>
     </div>

     <label className="check">
      <input type="checkbox" disabled={busy} checked={remember} onChange={e=>setRemember(e.target.checked)}/>
      Encrypt and save locally on Windows (never uploaded to any third-party server)
     </label>
    </div>

    {statusMsg&&<p role="status" className="settings-hub-notice">{statusMsg}</p>}
    {error&&<p role="alert" className="error">{error}</p>}

    <div className="setup-wizard-actions">
     <button type="button" disabled={busy||(!apiKey.trim()&&provider!=='custom')} onClick={()=>saveCloud(true)}>{busy?'Verifying…':'Test & Save Key'}</button>
     <button type="button" className="secondary" disabled={busy||(!apiKey.trim()&&provider!=='custom')} onClick={()=>saveCloud(false)}>Save Without Testing</button>
    </div>
   </div>:<div className="setup-wizard-body">
    <div className="setup-provider-pills">
     <button type="button" className={'setup-provider-pill'+(localEngine==='ollama'?' selected':' secondary')} onClick={()=>{setLocalEngine('ollama');setLocalModel('auto:balanced');}}>
      <span>Ollama</span>
      <small>{localScan?.ollama?.online?`Online · ${localScan.ollama.models.length} models`:'Default :11434'}</small>
     </button>
     <button type="button" className={'setup-provider-pill'+(localEngine==='lmstudio'?' selected':' secondary')} onClick={()=>{setLocalEngine('lmstudio');setLocalModel('auto:balanced');}}>
      <span>LM Studio / Local OpenAI</span>
      <small>{localScan?.lmstudio?.online?`Online · ${localScan.lmstudio.models.length} models`:'Default :1234/v1'}</small>
     </button>
    </div>

    <div className="setup-form-grid">
     <label>
      <span>{localEngine==='ollama'?'Ollama Server URL':'LM Studio / OpenAI-Compatible Local URL'}</span>
      <input type="text" disabled={busy} value={localEngine==='ollama'?ollamaUrl:lmstudioUrl} onChange={e=>localEngine==='ollama'?setOllamaUrl(e.target.value):setLmstudioUrl(e.target.value)}/>
     </label>

     <div className="setup-two-col">
      <label>
       <span>Detected Local Models</span>
       <select disabled={busy} value={[...AUTO_TIERS.map(t=>t.id),...activeLocalModels].includes(localModel)?localModel:''} onChange={e=>{if(e.target.value)setLocalModel(e.target.value);}}>
        <optgroup label="Smart Auto">
         {AUTO_TIERS.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
        </optgroup>
        <optgroup label="Installed Local Models">
         {activeLocalModels.length?activeLocalModels.map(m=><option key={m} value={m}>{m}</option>):<option value="" disabled>No local models detected yet</option>}
        </optgroup>
       </select>
      </label>
      <label>
       <span>Or Type Exact Local Model ID</span>
       <input type="text" disabled={busy} value={localModel} onChange={e=>setLocalModel(e.target.value)} placeholder="auto:balanced or llama3.2"/>
      </label>
     </div>

     <p className="setup-local-hint">Need a local engine? Install <a className="setup-inline-link" href="https://ollama.com/download" target="_blank" rel="noopener noreferrer">Ollama ↗</a> (then run <code>ollama pull qwen3:8b</code>) or start Local Server in <a className="setup-inline-link" href="https://lmstudio.ai/" target="_blank" rel="noopener noreferrer">LM Studio ↗</a>.</p>
    </div>

    {statusMsg&&<p role="status" className="settings-hub-notice">{statusMsg}</p>}
    {error&&<p role="alert" className="error">{error}</p>}

    <div className="setup-wizard-actions">
     <button type="button" disabled={busy} onClick={saveLocal}>{busy?'Connecting…':'Connect Local Model'}</button>
     <button type="button" className="secondary" disabled={busy} onClick={scanLocal}>↻ Rescan Local Servers</button>
    </div>
   </div>}

   <footer className="setup-wizard-footer">
    <small>Your keys are stored locally in <code>%LOCALAPPDATA%\DeskPilot\data</code> with Windows encryption.</small>
    <button type="button" className="secondary compact-btn" disabled={busy} onClick={closeModal}>Cancel</button>
   </footer>
  </div>
 </div>;
}
