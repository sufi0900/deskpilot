import StorageOverview from './StorageOverview.jsx';
import React,{useState,useEffect} from 'react';

const inputLabel={gemini:'Gemini Live',groq:'Groq transcription',local:'Local Whisper'};

const CLOUD_ORDER=['gemini','groq','openrouter','openai','anthropic','deepseek','mistral','xai','custom'];

function detectPrefix(raw=''){
 const k=String(raw||'').trim();
 if(/^AIza[0-9A-Za-z_-]{20,}$/.test(k))return 'gemini';
 if(/^sk-ant-[0-9A-Za-z_-]{20,}$/.test(k))return 'anthropic';
 if(/^gsk_[0-9A-Za-z_-]{20,}$/.test(k))return 'groq';
 if(/^sk-or-[0-9A-Za-z_-]{20,}$/.test(k))return 'openrouter';
 if(/^xai-[0-9A-Za-z_-]{20,}$/.test(k))return 'xai';
 if(/^sk-proj-[0-9A-Za-z_-]{20,}$/.test(k)||/^sk-svcacct-[0-9A-Za-z_-]{20,}$/.test(k))return 'openai';
 return null;
}

export default function SettingsOverview({configuration,health,disabled,onConfigure,onReconnect,onOpenWizard,onProvidersChanged,call,children}){
 const c=configuration;
 const [hub,setHub]=useState(null);
 const [selectedCloud,setSelectedCloud]=useState('gemini');
 const [cloudKey,setCloudKey]=useState('');
 const [cloudModel,setCloudModel]=useState('gemini-2.5-flash');
 const [cloudBaseUrl,setCloudBaseUrl]=useState('');
 const [cloudRemember,setCloudRemember]=useState(true);

 const [ollamaUrl,setOllamaUrl]=useState('http://127.0.0.1:11434');
 const [ollamaModel,setOllamaModel]=useState(()=>localStorage.getItem('pcva-ollama-model')||'qwen3:8b');
 const [lmstudioUrl,setLmstudioUrl]=useState('http://127.0.0.1:1234/v1');
 const [lmstudioModel,setLmstudioModel]=useState('local-model');

 const [chatgptModels,setChatgptModels]=useState([]);
 const [chatgptModel,setChatgptModel]=useState(()=>localStorage.getItem('pcva-chatgpt-model')||'auto');

 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [err,setErr]=useState('');

 async function refreshHub(keepSelection=true){
  if(!call)return;
  try{
   const status=await call('GET','/providers/status');
   setHub(status);
   const p=status?.providers?.[selectedCloud];
   if(p){
    setCloudModel(p.model||p.defaultModel||'');
    setCloudBaseUrl(p.baseUrl||'');
   }
   if(status?.providers?.ollama?.baseUrl)setOllamaUrl(status.providers.ollama.baseUrl);
   if(status?.providers?.ollama?.model)setOllamaModel(status.providers.ollama.model);
   else if(status?.local?.ollama?.models?.length)setOllamaModel(status.local.ollama.models[0]);
   if(status?.providers?.lmstudio?.baseUrl)setLmstudioUrl(status.providers.lmstudio.baseUrl);
   if(status?.providers?.lmstudio?.model)setLmstudioModel(status.providers.lmstudio.model);
   else if(status?.local?.lmstudio?.models?.length)setLmstudioModel(status.local.lmstudio.models[0]);
   if(status?.chatgpt?.connected){
    try{const m=await call('GET','/chatgpt/models');setChatgptModels(m.models||[]);}catch{}
   }else{
    setChatgptModels([]);
   }
   if(!keepSelection)onProvidersChanged?.();
  }catch(e){
   setErr(e.message||String(e));
  }
 }
 useEffect(()=>{refreshHub(true);},[]);

 function pickCloudTab(id){
  setSelectedCloud(id);
  setCloudKey('');
  setErr('');
  setNotice('');
  const p=hub?.providers?.[id];
  if(p){
   setCloudModel(p.model||p.defaultModel||'');
   setCloudBaseUrl(p.baseUrl||'');
  }
 }

 async function act(fn,msg=''){
  setBusy(true);setErr('');setNotice('');
  try{
   const res=await fn();
   if(typeof res==='string'&&res)setNotice(res);
   else if(msg)setNotice(msg);
   await refreshHub(true);
   onProvidersChanged?.();
  }catch(e){
   setErr(e.message||String(e));
  }finally{
   setBusy(false);
  }
 }

 const activeCloud=hub?.providers?.[selectedCloud]||{id:selectedCloud,name:selectedCloud,models:[],baseUrl:'',defaultModel:''};
 const ollamaOnline=Boolean(hub?.local?.ollama?.online);
 const ollamaModels=hub?.local?.ollama?.models||[];
 const lmstudioOnline=Boolean(hub?.local?.lmstudio?.online);
 const lmstudioModels=hub?.local?.lmstudio?.models||[];
 const chatgptStatus=hub?.chatgpt||{connected:false,account:''};

 const configuredCount=Object.values(hub?.providers||{}).filter(p=>p.configured).length+(chatgptStatus.connected?1:0)+(ollamaOnline&&ollamaModels.length?1:0)+(lmstudioOnline&&lmstudioModels.length?1:0);

 return <div className="settings-home">
  <section className="settings-intro">
   <span className="settings-eyebrow">DESKPILOT WORKSPACE</span>
   <h2>Settings &amp; Universal AI Hub</h2>
   <p>Use <strong>any Cloud API key</strong> (Gemini free tier, Groq free tier, OpenRouter, OpenAI, Claude, DeepSeek, Mistral, xAI, or Custom URL) or connect a <strong>Local AI model</strong> (Ollama / LM Studio) running privately on your PC.</p>
  </section>

  {err&&<p role="alert" className="error">{err}</p>}
  {notice&&<p role="status" className="settings-hub-notice">{notice}</p>}

  <section className="settings-primary" aria-label="Universal AI Providers">
   <div className="settings-card-heading">
    <div>
     <span className="settings-section-icon" aria-hidden="true">✦</span>
     <h3>Universal AI Models &amp; API Keys Hub</h3>
     <p>Smart Auto automatically routes to your default or first configured provider. All API keys are encrypted locally on Windows using DPAPI.</p>
    </div>
    <div className="row" style={{margin:0}}>
     {typeof onOpenWizard==='function'&&<button disabled={busy||disabled} onClick={onOpenWizard}>⚡ Quick Setup Wizard</button>}
     <button className="secondary" disabled={busy||disabled} onClick={()=>act(async()=>{},'Refreshed provider status and local model catalogs.')}>↻ Refresh all</button>
    </div>
   </div>

   <div className="universal-default-bar">
    <label>
     <span>Default Smart Auto Priority</span>
     <select disabled={busy||disabled} value={hub?.defaultProvider||'auto'} onChange={e=>act(async()=>{await call('POST','/providers/default',{provider:e.target.value});},'Updated default Smart Auto provider.')}>
      <option value="auto">Automatic (First configured Cloud Key ➔ Local Model)</option>
      {CLOUD_ORDER.map(id=>{
       const p=hub?.providers?.[id];
       if(!p)return null;
       return <option key={id} value={id}>{p.name}{p.configured?' ✓ (Configured)':''}</option>;
      })}
      <option value="ollama">Local Ollama{ollamaOnline?` ✓ (${ollamaModels.length} models)`:''}</option>
      <option value="lmstudio">LM Studio / Local OpenAI{lmstudioOnline?` ✓ (${lmstudioModels.length} models)`:''}</option>
      <option value="chatgpt">ChatGPT Plus OAuth{chatgptStatus.connected?' ✓ (Connected)':''}</option>
     </select>
    </label>
    <span className={'connection-badge '+(configuredCount>0?'connected':'')}>{configuredCount>0?`${configuredCount} provider${configuredCount===1?'':'s'} ready`:'No provider connected yet'}</span>
   </div>

   <article className="provider-hub-card universal-cloud-card">
    <div className="provider-hub-header">
     <div><strong>1. Cloud API Keys (Any Provider)</strong><small>Paste any key — Gemini, Groq, OpenRouter, OpenAI, Claude, DeepSeek, Mistral, xAI, or Custom OpenAI URL</small></div>
     <span className={'connection-badge '+(activeCloud.configured?'connected':'')}>{activeCloud.configured?`${activeCloud.name} · Saved`:`${activeCloud.name} · Not set`}</span>
    </div>

    <div className="setup-provider-pills" role="tablist" aria-label="Cloud API providers">
     {CLOUD_ORDER.map(id=>{
      const p=hub?.providers?.[id];
      const name=p?.name||id;
      const isSet=Boolean(p?.configured);
      return <button key={id} type="button" role="tab" aria-selected={selectedCloud===id} className={'setup-provider-pill'+(selectedCloud===id?' selected':' secondary')} onClick={()=>pickCloudTab(id)}>
       <span>{isSet?'● ':''}{name}</span>
       <small>{isSet?'Key saved':(p?.badge||'API key')}</small>
      </button>;
     })}
    </div>

    <div className="setup-form-grid">
     <label>
      <span>{activeCloud.name} API Key {activeCloud.keyUrl&&<a className="setup-inline-link" href={activeCloud.keyUrl} target="_blank" rel="noopener noreferrer">Get key ↗</a>}</span>
      <input type="password" autoComplete="off" disabled={busy||disabled} value={cloudKey} onChange={e=>{
       const v=e.target.value;
       setCloudKey(v);
       const hit=detectPrefix(v);
       if(hit&&hit!==selectedCloud&&hub?.providers?.[hit]){
        setSelectedCloud(hit);
        setCloudModel(hub.providers[hit].model||hub.providers[hit].defaultModel||'');
        setCloudBaseUrl(hub.providers[hit].baseUrl||'');
        setNotice(`Auto-detected ${hub.providers[hit].name} key.`);
       }
      }} placeholder={activeCloud.configured?'Key already saved — paste a new key to replace':(activeCloud.keyPlaceholder||'Paste your API key here')}/>
     </label>

     {(selectedCloud==='custom'||selectedCloud==='openai'||selectedCloud==='openrouter')&&<label>
      <span>API Base URL {selectedCloud!=='custom'?'(leave default unless using a compatible proxy)':''}</span>
      <input type="text" disabled={busy||disabled} value={cloudBaseUrl} onChange={e=>setCloudBaseUrl(e.target.value)} placeholder={activeCloud.baseUrl||'https://api.openai.com/v1'}/>
     </label>}

     <div className="setup-two-col">
      {Array.isArray(activeCloud.models)&&activeCloud.models.length>0&&<label>
       <span>Recommended Model</span>
       <select disabled={busy||disabled} value={activeCloud.models.some(m=>m.id===cloudModel)?cloudModel:''} onChange={e=>{if(e.target.value)setCloudModel(e.target.value);}}>
        {activeCloud.models.map(m=><option key={m.id} value={m.id}>{m.label||m.id}</option>)}
        {!activeCloud.models.some(m=>m.id===cloudModel)&&<option value="">Custom model ID…</option>}
       </select>
      </label>}
      <label>
       <span>Model ID (type any supported model)</span>
       <input type="text" disabled={busy||disabled} value={cloudModel} onChange={e=>setCloudModel(e.target.value)} placeholder={activeCloud.defaultModel||'model-id'}/>
      </label>
     </div>

     <label className="check">
      <input type="checkbox" disabled={busy||disabled} checked={cloudRemember} onChange={e=>setCloudRemember(e.target.checked)}/>
      Encrypt &amp; remember API key with Windows DPAPI
     </label>
    </div>

    <div className="row">
     <button disabled={busy||disabled||(!cloudKey.trim()&&!activeCloud.configured&&selectedCloud!=='custom')} onClick={()=>act(async()=>{
      await call('POST','/providers/save',{provider:selectedCloud,key:cloudKey.trim()||undefined,model:cloudModel.trim(),baseUrl:cloudBaseUrl.trim()||undefined,remember:cloudRemember,markSetupComplete:true});
      setCloudKey('');
      if(selectedCloud==='gemini'){try{localStorage.setItem('pcva-gemini-model',cloudModel.trim());}catch{}}
     },`${activeCloud.name} settings saved.`)}>Save {activeCloud.name}</button>
     <button className="secondary" disabled={busy||disabled||(!cloudKey.trim()&&!activeCloud.configured&&selectedCloud!=='custom')} onClick={()=>act(async()=>{
      const res=await call('POST','/providers/test',{provider:selectedCloud,key:cloudKey.trim()||undefined,model:cloudModel.trim(),baseUrl:cloudBaseUrl.trim()||undefined});
      return `${res.detail} (Model: ${res.model})`;
     })}>Test connection</button>
     {activeCloud.configured&&<button className="secondary" disabled={busy||disabled} onClick={()=>act(async()=>{await call('POST','/providers/clear',{provider:selectedCloud});setCloudKey('');},`Removed ${activeCloud.name} API key.`)}>Remove key</button>}
    </div>
   </article>

   <div className="provider-hub-grid" style={{marginTop:'16px'}}>
    <article className="provider-hub-card">
     <div className="provider-hub-header">
      <div><strong>2. Local AI (Ollama)</strong><small>100% private &amp; offline on your PC</small></div>
      <span className={'connection-badge '+(ollamaOnline?'connected':'')}>{ollamaOnline?`Online (${ollamaModels.length} models)`:'Offline'}</span>
     </div>
     <p className="provider-hub-desc">Run open-weight models locally with zero API fees. Install Ollama and pull any model (e.g. <code>ollama pull qwen3:8b</code> or <code>llama3.2</code>).</p>
     <label>Ollama Server URL
      <input type="text" disabled={busy||disabled} value={ollamaUrl} onChange={e=>setOllamaUrl(e.target.value)} placeholder="http://127.0.0.1:11434"/>
     </label>
     <label>Preferred Local Ollama model
      <select disabled={busy||disabled} value={ollamaModel} onChange={e=>{setOllamaModel(e.target.value);try{localStorage.setItem('pcva-ollama-model',e.target.value);}catch{}}}>
       {[...new Set([ollamaModel,...ollamaModels].filter(Boolean))].map(m=><option key={m} value={m}>{m}</option>)}
      </select>
     </label>
     <div className="row">
      <button disabled={busy||disabled} onClick={()=>act(async()=>{
       await call('POST','/providers/save',{provider:'ollama',baseUrl:ollamaUrl.trim(),model:ollamaModel,markSetupComplete:true});
       try{localStorage.setItem('pcva-ollama-model',ollamaModel);}catch{}
      },'Saved Local Ollama settings.')}>Save Ollama</button>
      <button className="secondary" disabled={busy||disabled} onClick={()=>act(async()=>{
       const res=await call('POST','/providers/test',{provider:'ollama',baseUrl:ollamaUrl.trim(),model:ollamaModel});
       return res.detail;
      })}>Test &amp; scan</button>
     </div>
    </article>

    <article className="provider-hub-card">
     <div className="provider-hub-header">
      <div><strong>3. LM Studio / Local OpenAI</strong><small>Connect LM Studio, llama.cpp, Jan, or vLLM</small></div>
      <span className={'connection-badge '+(lmstudioOnline?'connected':'')}>{lmstudioOnline?`Online (${lmstudioModels.length} models)`:'Offline'}</span>
     </div>
     <p className="provider-hub-desc">Connect any local OpenAI-compatible inference server running on your PC (default LM Studio port <code>1234</code>).</p>
     <label>Local OpenAI Base URL
      <input type="text" disabled={busy||disabled} value={lmstudioUrl} onChange={e=>setLmstudioUrl(e.target.value)} placeholder="http://127.0.0.1:1234/v1"/>
     </label>
     <label>Local Model ID
      <input list="lmstudio-models-list" disabled={busy||disabled} value={lmstudioModel} onChange={e=>setLmstudioModel(e.target.value)} placeholder="local-model"/>
      <datalist id="lmstudio-models-list">{lmstudioModels.map(m=><option key={m} value={m}/>)}</datalist>
     </label>
     <div className="row">
      <button disabled={busy||disabled} onClick={()=>act(async()=>{
       await call('POST','/providers/save',{provider:'lmstudio',baseUrl:lmstudioUrl.trim(),model:lmstudioModel.trim()||'local-model',markSetupComplete:true});
      },'Saved LM Studio / Local server settings.')}>Save Local Server</button>
      <button className="secondary" disabled={busy||disabled} onClick={()=>act(async()=>{
       const res=await call('POST','/providers/test',{provider:'lmstudio',baseUrl:lmstudioUrl.trim(),model:lmstudioModel.trim()});
       return res.detail;
      })}>Test &amp; scan</button>
     </div>
    </article>

    <article className="provider-hub-card">
     <div className="provider-hub-header">
      <div><strong>4. ChatGPT Plus OAuth (Optional)</strong><small>Use your existing ChatGPT subscription</small></div>
      <span className={'connection-badge '+(chatgptStatus.connected?'connected':'')}>{chatgptStatus.connected?'Connected'+(chatgptStatus.account?' · '+chatgptStatus.account:''):'Not connected'}</span>
     </div>
     <p className="provider-hub-desc">Optionally sign in with an existing ChatGPT Plus account via official OAuth instead of paying for an API key.</p>
     <label>Preferred ChatGPT model
      <select disabled={busy||disabled} value={chatgptModel} onChange={e=>{setChatgptModel(e.target.value);try{localStorage.setItem('pcva-chatgpt-model',e.target.value);}catch{}}}>
       <option value="auto">Automatic (best available account model)</option>
       {chatgptModels.map(m=><option key={m.slug} value={m.slug}>{m.display_name||m.slug}</option>)}
      </select>
     </label>
     <div className="row">
      <button disabled={busy||disabled} onClick={()=>act(async()=>{await call('POST','/chatgpt/login');},'ChatGPT Plus account connected successfully.')}>{chatgptStatus.connected?'Reconnect':'Sign in with ChatGPT Plus'}</button>
      {chatgptStatus.connected&&<button className="secondary" disabled={busy||disabled} onClick={()=>act(async()=>{await call('POST','/chatgpt/logout');},'Signed out of ChatGPT Plus.')}>Sign out</button>}
     </div>
    </article>
   </div>
  </section>

  <section className="settings-primary" aria-label="Assistant configuration"><div className="settings-card-heading"><div><span className="settings-section-icon" aria-hidden="true">◈</span><h3>Voice &amp; intelligence</h3><p>Calls use the provider/model selected in their conversation. Configure separate recognition and speech output in Conversation tools.</p></div><button disabled={disabled} onClick={onConfigure}>Configure call audio</button></div><dl className="settings-summary"><div><dt>Voice input</dt><dd>{inputLabel[c.input]||c.input}</dd></div><div><dt>Reasoning</dt><dd>{c.reasoning}</dd></div><div><dt>Voice output</dt><dd>{c.output.provider==='live'?'Gemini Live':c.output.provider==='piper'?'Piper · Local':c.output.provider}</dd></div><div><dt>Reply language</dt><dd>{c.output.language}</dd></div></dl>{disabled&&<p role="status">End the active session before changing your assistant.</p>}<small>Conversation tools contain the current call audio settings. Saved Gemini and Groq keys above are shared automatically with voice features.</small></section>
  <StorageOverview call={call}/>
  <section className="settings-secondary" aria-label="Connection and session"><div className="settings-card-heading"><div><h3>Connection &amp; session</h3><p>Check the local engine and your active workspace.</p></div><span className={'connection-badge '+(health?'connected':'')}>{health?'Engine connected':'Connecting'}</span></div>{!health&&<button onClick={onReconnect} disabled={disabled}>Reconnect engine</button>}<details><summary>Engine details</summary><dl><dt>Workspace</dt><dd className="settings-path">{health?.workspace||'Checking…'}</dd><dt>Local Whisper input</dt><dd>{health?.voice_ready?'Installed':'Optional · separate from Piper output'}</dd></dl></details><div id="session-settings-slot"/></section><details className="settings-updates"><summary>Updates &amp; delivery history</summary><p className="settings-help">Previous assistant notifications and delivery acknowledgements.</p>{children}</details>
 </div>;
}
