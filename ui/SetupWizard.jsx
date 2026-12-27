import React,{useEffect,useState} from 'react';

const CLOUD_LIST=[
 {id:'gemini',name:'Google Gemini',badge:'Free tier',keyUrl:'https://aistudio.google.com/apikey',keyPlaceholder:'AIzaSy...',defaultModel:'gemini-2.5-flash',baseUrl:'https://generativelanguage.googleapis.com/v1beta',models:['gemini-2.5-flash','gemini-2.5-flash-lite','gemini-2.5-pro','gemini-2.0-flash','gemini-flash-latest']},
 {id:'groq',name:'Groq Cloud',badge:'Free · Ultra-fast',keyUrl:'https://console.groq.com/keys',keyPlaceholder:'gsk_...',defaultModel:'llama-3.3-70b-versatile',baseUrl:'https://api.groq.com/openai/v1',models:['llama-3.3-70b-versatile','llama-3.1-8b-instant','openai/gpt-oss-20b','qwen/qwen3-32b']},
 {id:'openrouter',name:'OpenRouter',badge:'300+ models · Free',keyUrl:'https://openrouter.ai/keys',keyPlaceholder:'sk-or-v1-...',defaultModel:'meta-llama/llama-3.3-70b-instruct:free',baseUrl:'https://openrouter.ai/api/v1',models:['meta-llama/llama-3.3-70b-instruct:free','deepseek/deepseek-chat-v3-0324:free','google/gemini-2.5-flash','anthropic/claude-3.7-sonnet','openai/gpt-4o-mini']},
 {id:'openai',name:'OpenAI API',badge:'GPT-4.1 / 4o',keyUrl:'https://platform.openai.com/api-keys',keyPlaceholder:'sk-proj-...',defaultModel:'gpt-4.1-mini',baseUrl:'https://api.openai.com/v1',models:['gpt-4.1-mini','gpt-4.1','gpt-4o','gpt-4o-mini','o3-mini']},
 {id:'anthropic',name:'Anthropic Claude',badge:'Claude API',keyUrl:'https://console.anthropic.com/settings/keys',keyPlaceholder:'sk-ant-api03-...',defaultModel:'claude-sonnet-4-5',baseUrl:'https://api.anthropic.com/v1',models:['claude-sonnet-4-5','claude-3-7-sonnet-latest','claude-3-5-haiku-latest']},
 {id:'deepseek',name:'DeepSeek',badge:'V3 / R1',keyUrl:'https://platform.deepseek.com/api_keys',keyPlaceholder:'sk-...',defaultModel:'deepseek-chat',baseUrl:'https://api.deepseek.com/v1',models:['deepseek-chat','deepseek-reasoner']},
 {id:'mistral',name:'Mistral AI',badge:'Fast & EU',keyUrl:'https://console.mistral.ai/api-keys',keyPlaceholder:'Mistral API key...',defaultModel:'mistral-small-latest',baseUrl:'https://api.mistral.ai/v1',models:['mistral-small-latest','mistral-large-latest','codestral-latest']},
 {id:'xai',name:'xAI (Grok)',badge:'Grok 3',keyUrl:'https://console.x.ai/',keyPlaceholder:'xai-...',defaultModel:'grok-3-mini',baseUrl:'https://api.x.ai/v1',models:['grok-3-mini','grok-3']},
 {id:'custom',name:'Custom OpenAI API',badge:'Any URL',keyUrl:'',keyPlaceholder:'API key (if required)',defaultModel:'gpt-4o-mini',baseUrl:'https://api.together.xyz/v1',models:[]}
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

 const [localEngine,setLocalEngine]=useState(initialProvider==='lmstudio'?'lmstudio':'ollama');
 const [ollamaUrl,setOllamaUrl]=useState('http://127.0.0.1:11434');
 const [lmstudioUrl,setLmstudioUrl]=useState('http://127.0.0.1:1234/v1');
 const [localScan,setLocalScan]=useState(null);
 const [localModel,setLocalModel]=useState('');

 const [busy,setBusy]=useState(false);
 const [statusMsg,setStatusMsg]=useState('');
 const [error,setError]=useState('');

 const activeMeta=CLOUD_LIST.find(x=>x.id===provider)||CLOUD_LIST[0];

 function selectCloudProvider(id){
  const meta=CLOUD_LIST.find(x=>x.id===id)||CLOUD_LIST[0];
  setProvider(meta.id);
  setModel(meta.defaultModel);
  setBaseUrl(meta.baseUrl);
  setError('');
  setStatusMsg('');
 }

 function onKeyChange(val){
  setApiKey(val);
  setError('');
  const hit=detectFromKey(val);
  if(hit){
   setDetectedNote(`Auto-detected ${hit.label}`);
   if(hit.id!==provider){
    const meta=CLOUD_LIST.find(x=>x.id===hit.id);
    if(meta){
     setProvider(meta.id);
     setModel(meta.defaultModel);
     setBaseUrl(meta.baseUrl);
    }
   }
  }else{
   setDetectedNote('');
  }
 }

 async function scanLocal(){
  setBusy(true);setError('');setStatusMsg('');
  try{
   const res=await call('POST','/providers/detect-local',{ollamaUrl,lmstudioUrl});
   setLocalScan(res);
   if(res?.ollama?.online&&res.ollama.models?.length){
    setLocalEngine('ollama');
    setLocalModel(res.ollama.models[0]);
    setStatusMsg(`Found Ollama running with ${res.ollama.models.length} installed model(s).`);
   }else if(res?.lmstudio?.online&&res.lmstudio.models?.length){
    setLocalEngine('lmstudio');
    setLocalModel(res.lmstudio.models[0]);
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
   if(!model.trim())throw Error('Enter or select a model ID.');
   if(testFirst){
    setStatusMsg(`Verifying ${activeMeta.name} connection…`);
    await call('POST','/providers/test',{provider,key:trimmedKey,model:model.trim(),baseUrl:baseUrl.trim()});
   }
   await call('POST','/providers/save',{
    provider,
    key:trimmedKey,
    model:model.trim(),
    baseUrl:baseUrl.trim(),
    remember,
    setAsDefault:true,
    markSetupComplete:true
   });
   onComplete?.({provider,model:model.trim()});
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
   const chosenModel=localModel.trim()||(localEngine==='ollama'?'qwen3:8b':'local-model');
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

 return <div className="setup-wizard-backdrop" role="dialog" aria-modal="true" aria-labelledby="setup-wizard-title" onKeyDown={e=>{if(e.key==='Escape'&&!busy)closeModal();}}>
  <div className="setup-wizard-modal">
   <header className="setup-wizard-header">
    <div>
     <span className="badge">CONNECT AI PROVIDER</span>
     <h2 id="setup-wizard-title">{initialProvider?`Update ${activeMeta.name}`:'Add an API Key or Local Model'}</h2>
     <p>{promptMessage||'Connect any Cloud API key (free tiers available for Gemini, Groq & OpenRouter) or a Local AI model running privately on your PC. Keys are encrypted locally with Windows DPAPI.'}</p>
    </div>
    <button type="button" className="secondary compact-btn setup-close-btn" aria-label="Close" disabled={busy} onClick={closeModal}>✕</button>
   </header>

   <div className="setup-pathway-tabs" role="tablist" aria-label="AI connection pathway">
    <button type="button" role="tab" aria-selected={pathway==='cloud'} className={'setup-pathway-card'+(pathway==='cloud'?' is-active':'')} onClick={()=>{setPathway('cloud');setError('');setStatusMsg('');}}>
     <strong>☁️ Cloud API Key</strong>
     <small>Gemini (Free), Groq (Free), OpenRouter, OpenAI, Claude, DeepSeek, Mistral, xAI, or Custom URL</small>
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
      <input type="password" autoComplete="off" autoFocus disabled={busy} value={apiKey} onChange={e=>onKeyChange(e.target.value)} placeholder={activeMeta.keyPlaceholder}/>
      {detectedNote&&<small className="setup-detected-pill">✓ {detectedNote}</small>}
      {!detectedNote&&<small>Paste any Gemini (<code>AIza...</code>), Groq (<code>gsk_...</code>), OpenRouter (<code>sk-or-...</code>), Claude (<code>sk-ant-...</code>), or OpenAI (<code>sk-...</code>) key — DeskPilot auto-detects the provider.</small>}
     </label>

     {provider==='custom'&&<label>
      <span>OpenAI-Compatible Base URL</span>
      <input type="text" disabled={busy} value={baseUrl} onChange={e=>setBaseUrl(e.target.value)} placeholder="https://api.together.xyz/v1"/>
     </label>}

     <div className="setup-two-col">
      {activeMeta.models.length>0&&<label>
       <span>Recommended Model</span>
       <select disabled={busy} value={activeMeta.models.includes(model)?model:''} onChange={e=>{if(e.target.value)setModel(e.target.value);}}>
        {activeMeta.models.map(m=><option key={m} value={m}>{m}</option>)}
        {!activeMeta.models.includes(model)&&<option value="">Custom model ID…</option>}
       </select>
      </label>}
      <label>
       <span>Model ID (editable)</span>
       <input type="text" disabled={busy} value={model} onChange={e=>setModel(e.target.value)} placeholder={activeMeta.defaultModel}/>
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
     <button type="button" className={'setup-provider-pill'+(localEngine==='ollama'?' selected':' secondary')} onClick={()=>{setLocalEngine('ollama');const m=localScan?.ollama?.models?.[0];if(m)setLocalModel(m);}}>
      <span>Ollama</span>
      <small>{localScan?.ollama?.online?`Online · ${localScan.ollama.models.length} models`:'Default :11434'}</small>
     </button>
     <button type="button" className={'setup-provider-pill'+(localEngine==='lmstudio'?' selected':' secondary')} onClick={()=>{setLocalEngine('lmstudio');const m=localScan?.lmstudio?.models?.[0];if(m)setLocalModel(m);}}>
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
       <select disabled={busy||!activeLocalModels.length} value={activeLocalModels.includes(localModel)?localModel:''} onChange={e=>{if(e.target.value)setLocalModel(e.target.value);}}>
        {activeLocalModels.length?activeLocalModels.map(m=><option key={m} value={m}>{m}</option>):<option value="">No local models detected yet</option>}
       </select>
      </label>
      <label>
       <span>Or Type Exact Local Model ID</span>
       <input type="text" disabled={busy} value={localModel} onChange={e=>setLocalModel(e.target.value)} placeholder={localEngine==='ollama'?'e.g. llama3.2, qwen3:8b':'e.g. local-model'}/>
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
