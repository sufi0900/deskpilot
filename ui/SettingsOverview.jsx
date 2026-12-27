import StorageOverview from './StorageOverview.jsx';
import React,{useState,useEffect} from 'react';

const inputLabel={gemini:'Gemini Live',groq:'Groq transcription',local:'Local Whisper'};
const CLOUD_ORDER=['gemini','groq','openrouter','openai','anthropic','deepseek','mistral','xai','custom'];

export default function SettingsOverview({configuration,health,disabled,onConfigure,onReconnect,onOpenWizard,onProvidersChanged,onExportDiagnostics,updateInfo=null,onCheckUpdates=null,onOpenUpdateModal=null,onInstallUpdate=null,showDevTelemetry=false,onToggleDevTelemetry=null,providersVersion=0,call,children}){
 const c=configuration;
 const [hub,setHub]=useState(null);
 const [customDrafts,setCustomDrafts]=useState({});
 const [addingCustomFor,setAddingCustomFor]=useState(null);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [err,setErr]=useState('');

 async function refreshHub(){
  if(!call)return;
  try{
   const status=await call('GET','/providers/status');
   setHub(status);
  }catch(e){
   setErr(e.message||String(e));
  }
 }
 useEffect(()=>{refreshHub();},[providersVersion]);

 async function act(fn,msg=''){
  setBusy(true);setErr('');setNotice('');
  try{
   const res=await fn();
   if(typeof res==='string'&&res)setNotice(res);
   else if(msg)setNotice(msg);
   await refreshHub();
   onProvidersChanged?.();
  }catch(e){
   setErr(e.message||String(e));
  }finally{
   setBusy(false);
  }
 }

 const ollamaOnline=Boolean(hub?.local?.ollama?.online);
 const ollamaModels=hub?.local?.ollama?.models||[];
 const lmstudioOnline=Boolean(hub?.local?.lmstudio?.online);
 const lmstudioModels=hub?.local?.lmstudio?.models||[];
 const chatgptStatus=hub?.chatgpt||{connected:false,account:''};
 const defaultProv=hub?.defaultProvider||'auto';

 const connectedRows=[];
 for(const id of CLOUD_ORDER){
  const p=hub?.providers?.[id];
  if(!p?.configured)continue;
  connectedRows.push({
   id,
   name:p.name,
   kind:'Cloud API Key',
   credentialLabel:p.keyHint||'Encrypted key saved',
   model:p.model||p.defaultModel,
   models:Array.isArray(p.models)?p.models:[],
   liveModelsCount:p.liveModelsCount||0,
   isDefault:defaultProv===id,
   online:true,
   removable:true,
   editable:true,
   canSyncModels:true
  });
 }
 if(hub?.providers?.ollama?.configured||(ollamaOnline&&ollamaModels.length>0)){
  const p=hub?.providers?.ollama||{};
  connectedRows.push({
   id:'ollama',
   name:'Local Ollama',
   kind:'Local Model',
   credentialLabel:p.baseUrl||'http://127.0.0.1:11434',
   model:p.model||ollamaModels[0]||'auto:balanced',
   models:[
    {id:'auto:balanced',label:'✦ Auto · Balanced (Recommended)'},
    {id:'auto:best',label:'✦ Auto · Latest Flagship (Best Quality)'},
    {id:'auto:fast',label:'✦ Auto · Fast & Lightweight (Lowest Cost)'},
    ...ollamaModels.map(m=>({id:m,label:m}))
   ],
   liveModelsCount:ollamaModels.length,
   isDefault:defaultProv==='ollama',
   online:ollamaOnline,
   removable:Boolean(p.configured),
   editable:true,
   canSyncModels:true
  });
 }
 if(hub?.providers?.lmstudio?.configured||(lmstudioOnline&&lmstudioModels.length>0)){
  const p=hub?.providers?.lmstudio||{};
  connectedRows.push({
   id:'lmstudio',
   name:'LM Studio / Local OpenAI',
   kind:'Local Model',
   credentialLabel:p.baseUrl||'http://127.0.0.1:1234/v1',
   model:p.model||lmstudioModels[0]||'auto:balanced',
   models:[
    {id:'auto:balanced',label:'✦ Auto · Balanced (Recommended)'},
    {id:'auto:best',label:'✦ Auto · Latest Flagship (Best Quality)'},
    {id:'auto:fast',label:'✦ Auto · Fast & Lightweight (Lowest Cost)'},
    ...lmstudioModels.map(m=>({id:m,label:m}))
   ],
   liveModelsCount:lmstudioModels.length,
   isDefault:defaultProv==='lmstudio',
   online:lmstudioOnline,
   removable:Boolean(p.configured),
   editable:true,
   canSyncModels:true
  });
 }
 if(chatgptStatus.connected){
  connectedRows.push({
   id:'chatgpt',
   name:'ChatGPT Plus OAuth',
   kind:'Subscription',
   credentialLabel:chatgptStatus.account||'Signed in',
   model:localStorage.getItem('pcva-chatgpt-model')||'auto',
   models:[],
   liveModelsCount:0,
   isDefault:defaultProv==='chatgpt',
   online:true,
   removable:true,
   editable:false,
   canSyncModels:false
  });
 }

 const effectiveAutoTarget=defaultProv!=='auto'?defaultProv:(connectedRows[0]?.id||'none');

 return <div className="settings-home">
  <section className="settings-intro">
   <span className="settings-eyebrow">MODELS &amp; SETTINGS</span>
   <h2>AI Providers &amp; API Keys</h2>
   <p>Manage your connected Cloud API keys and Local AI models in one place. All keys are encrypted locally on Windows using DPAPI.</p>
  </section>

  {err&&<p role="alert" className="error">{err}</p>}
  {notice&&<p role="status" className="settings-hub-notice">{notice}</p>}

  <section className="settings-primary" aria-label="Connected AI Providers">
   <div className="settings-card-heading">
    <div>
     <span className="settings-section-icon" aria-hidden="true">🔑</span>
     <h3>Your Connected API Keys &amp; Models</h3>
     <p>{connectedRows.length?`${connectedRows.length} provider${connectedRows.length===1?'':'s'} ready. Smart Auto uses your Default provider first.`:'No AI provider connected yet. Add a free Gemini/Groq/OpenRouter key or connect a local Ollama/LM Studio model.'}</p>
    </div>
    <div className="row" style={{margin:0}}>
     <button disabled={busy||disabled} onClick={()=>onOpenWizard?.({pathway:'cloud'})}>＋ Add API Key</button>
     <button className="secondary" disabled={busy||disabled} onClick={()=>onOpenWizard?.({pathway:'local'})}>＋ Connect Local Model</button>
    </div>
   </div>

   {!connectedRows.length?<div className="connected-empty-state">
    <strong>No API keys or local models added yet</strong>
    <p>Add any Cloud API key (Google Gemini free tier, Groq free tier, OpenRouter, OpenAI, Anthropic Claude, DeepSeek, Mistral, xAI, or any Custom OpenAI-compatible URL) or connect Ollama / LM Studio running privately on your PC.</p>
    <div className="row" style={{margin:'8px 0 0'}}>
     <button disabled={busy||disabled} onClick={()=>onOpenWizard?.({pathway:'cloud'})}>☁️ Add Cloud API Key</button>
     <button className="secondary" disabled={busy||disabled} onClick={()=>onOpenWizard?.({pathway:'local'})}>🖥️ Scan Local Models</button>
    </div>
   </div>:<div className="connected-keys-list" role="list">
    {connectedRows.map(row=>{
     const isEffectiveDefault=row.isDefault||(defaultProv==='auto'&&effectiveAutoTarget===row.id);
     return <article key={row.id} role="listitem" className={'connected-key-card'+(isEffectiveDefault?' is-default':'')}>
      <div className="connected-key-main">
       <div className="connected-key-title">
        <strong>{row.name}</strong>
        <span className="connected-key-kind">{row.kind}</span>
        {row.liveModelsCount>0&&<span className="connected-key-kind">{row.liveModelsCount} live models</span>}
        <span className={'connection-badge '+(row.online?'connected':'')}>{isEffectiveDefault?'● Active Default':row.online?'● Connected':'Offline'}</span>
       </div>
       <div className="connected-key-meta">
        <code className="key-fingerprint">{row.credentialLabel}</code>
        {row.models.length>0?<label className="inline-model-label">Model
         <select disabled={busy||disabled} value={row.models.some(m=>m.id===row.model)?row.model:''} onChange={e=>{
          const nextModel=e.target.value;
          if(!nextModel)return;
          act(async()=>{
           await call('POST','/providers/save',{provider:row.id,model:nextModel,markSetupComplete:true});
           if(row.id==='ollama'){try{localStorage.setItem('pcva-ollama-model',nextModel);}catch{}}
           if(row.id==='gemini'){try{localStorage.setItem('pcva-gemini-model',nextModel);}catch{}}
          },`Switched ${row.name} default model to ${nextModel}.`);
         }}>
          {row.models.map(m=><option key={m.id} value={m.id}>{m.label||m.id}</option>)}
          {!row.models.some(m=>m.id===row.model)&&<option value={row.model}>{row.model}</option>}
         </select>
        </label>:<span className="connected-model-pill">Model: <code>{row.model}</code></span>}
       </div>
      </div>

      <div className="connected-key-actions">
       {row.canSyncModels&&<button type="button" className="secondary compact-btn" disabled={busy||disabled} onClick={()=>act(async()=>{
        const res=await call('POST','/providers/fetch-models',{provider:row.id});
        return `Synced ${res.count} live models from ${row.name} (Balanced: ${res.recommended?.balanced||'auto'}).`;
       })} title="Live-fetch currently available models from this provider's API">↻ Sync Models</button>}
       {row.editable&&<button type="button" className="secondary compact-btn" disabled={busy||disabled} onClick={()=>setAddingCustomFor(addingCustomFor===row.id?null:row.id)} title="Manually add any custom or preview model ID">＋ Custom ID</button>}
       {!isEffectiveDefault&&<button type="button" className="secondary compact-btn" disabled={busy||disabled} onClick={()=>act(async()=>{await call('POST','/providers/default',{provider:row.id});},`Set ${row.name} as default provider.`)}>Set Default</button>}
       <button type="button" className="secondary compact-btn" disabled={busy||disabled} onClick={()=>act(async()=>{const res=await call('POST','/providers/test',{provider:row.id,model:row.model});return `${res.detail} (${res.model})`;})}>Test</button>
       {row.editable&&<button type="button" className="secondary compact-btn" disabled={busy||disabled} onClick={()=>onOpenWizard?.({pathway:row.kind==='Local Model'?'local':'cloud',provider:row.id})}>Update</button>}
       {row.removable&&<button type="button" className="secondary compact-btn danger-subtle-btn" disabled={busy||disabled} onClick={()=>{
        if(!window.confirm(`Remove ${row.name} from DeskPilot?`))return;
        act(async()=>{
         if(row.id==='chatgpt')await call('POST','/chatgpt/logout');
         else await call('POST','/providers/clear',{provider:row.id});
        },`Removed ${row.name}.`);
       }}>Remove</button>}
      </div>
      {addingCustomFor===row.id&&<div className="custom-model-inline-row">
       <input type="text" disabled={busy||disabled} value={customDrafts[row.id]||''} onChange={e=>setCustomDrafts(prev=>({...prev,[row.id]:e.target.value}))} placeholder={`Enter exact ${row.name} model ID (e.g. gemini-2.5-pro-preview)`}/>
       <button type="button" className="compact-btn" disabled={busy||disabled||!(customDrafts[row.id]||'').trim()} onClick={()=>act(async()=>{
        const mId=(customDrafts[row.id]||'').trim();
        await call('POST','/providers/custom-model',{provider:row.id,modelId:mId});
        setCustomDrafts(prev=>({...prev,[row.id]:''}));
        setAddingCustomFor(null);
       },`Added custom model ID to ${row.name}.`)}>Add &amp; Select</button>
      </div>}
     </article>;
    })}
   </div>}

   {!chatgptStatus.connected&&<div className="optional-oauth-bar">
    <div>
     <strong>Have a ChatGPT Plus subscription?</strong>
     <small>Optionally sign in with official OAuth instead of using an API key.</small>
    </div>
    <button type="button" className="secondary compact-btn" disabled={busy||disabled} onClick={()=>act(async()=>{await call('POST','/chatgpt/login');},'ChatGPT Plus account connected.')}>Sign in with ChatGPT Plus</button>
   </div>}
  </section>

  <section className="settings-primary" aria-label="Voice and Audio">
   <div className="settings-card-heading">
    <div>
     <span className="settings-section-icon" aria-hidden="true">🎙️</span>
     <h3>Voice &amp; Call Audio</h3>
     <p>Configure microphone recognition and spoken replies. Saved Gemini and Groq API keys above are shared automatically with voice features.</p>
    </div>
    <button className="secondary" disabled={disabled} onClick={onConfigure}>Configure call audio</button>
   </div>
   <dl className="settings-summary">
    <div><dt>Voice input</dt><dd>{inputLabel[c.input]||c.input}</dd></div>
    <div><dt>Reasoning</dt><dd>{c.reasoning}</dd></div>
    <div><dt>Voice output</dt><dd>{c.output.provider==='live'?'Gemini Live':c.output.provider==='piper'?'Piper · Local':c.output.provider}</dd></div>
    <div><dt>Reply language</dt><dd>{c.output.language}</dd></div>
   </dl>
  </section>

  <StorageOverview call={call}/>

  <section className="settings-secondary" aria-label="App Updates">
   <div className="settings-card-heading">
    <div>
     <h3>App Updates (1-Click In-App Upgrade)</h3>
     <p>{updateInfo?.updateAvailable?`DeskPilot v${updateInfo.latestVersion} is ready to install — downloads, verifies SHA-256, updates in-place, and restarts automatically.`:updateInfo?.status==='up_to_date'?`You are on the latest version (v${updateInfo.currentVersion}).`:'Check GitHub Releases for the latest DeskPilot version.'}</p>
    </div>
    <span className={'connection-badge '+(updateInfo?.updateAvailable?'update-ready':'connected')}>{updateInfo?.updateAvailable?`v${updateInfo.latestVersion} available`:`v${updateInfo?.currentVersion||'2.1.0'}`}</span>
   </div>
   {['downloading','verifying','installing'].includes(updateInfo?.status)&&<div className="update-progress-wrap">
    <div className="update-progress-bar"><div className="update-progress-fill" style={{width:`${updateInfo.percent||0}%`}}/></div>
    <small>{updateInfo.status==='downloading'?`Downloading update… ${updateInfo.percent||0}%`:updateInfo.status==='verifying'?'Verifying SHA-256 cryptographic checksum…':'Installing update and restarting DeskPilot…'}</small>
   </div>}
   {updateInfo?.error&&<p className="error">{updateInfo.error}</p>}
   <div className="row" style={{marginTop:'12px'}}>
    {updateInfo?.updateAvailable&&<button type="button" onClick={()=>(onOpenUpdateModal||onInstallUpdate)?.()}>{updateInfo.status==='ready'?`↻ Restart & Install v${updateInfo.latestVersion}`:updateInfo.status==='downloading'?`⬇ Viewing Download (${updateInfo.percent||0}%)`:updateInfo.status==='paused'?`↻ Resume Download (${updateInfo.percent||0}%)`:`⬆ View & Install v${updateInfo.latestVersion}`}</button>}
    {typeof onCheckUpdates==='function'&&<button type="button" className="secondary compact-btn" disabled={['checking','downloading','verifying','installing'].includes(updateInfo?.status)} onClick={onCheckUpdates}>{updateInfo?.status==='checking'?'Checking…':'↻ Check for Updates'}</button>}
    {updateInfo?.releaseUrl&&<a className="setup-inline-link" style={{alignSelf:'center'}} href={updateInfo.releaseUrl} target="_blank" rel="noopener noreferrer">View release notes ↗</a>}
   </div>
  </section>

  <section className="settings-secondary" aria-label="System and Advanced">
   <div className="settings-card-heading">
    <div>
     <h3>System &amp; Advanced</h3>
     <p>Local engine status, interface preferences, and diagnostic export.</p>
    </div>
    <span className={'connection-badge '+(health?'connected':'')}>{health?'Engine connected':'Connecting'}</span>
   </div>
   {!health&&<button onClick={onReconnect} disabled={disabled}>Reconnect engine</button>}
   <div className="advanced-toggles">
    {typeof onToggleDevTelemetry==='function'&&<label className="check">
     <input type="checkbox" checked={Boolean(showDevTelemetry)} onChange={e=>onToggleDevTelemetry(e.target.checked)}/>
     Show developer intent score &amp; evidence bucket telemetry under chat replies
    </label>}
   </div>
   <div className="row" style={{marginTop:'12px'}}>
    {typeof onExportDiagnostics==='function'&&<button type="button" className="secondary compact-btn" disabled={!health||busy} onClick={onExportDiagnostics}>Export Diagnostics JSON</button>}
    <button type="button" className="secondary compact-btn" disabled={busy||disabled} onClick={()=>act(async()=>{},'Refreshed provider status and local servers.')}>↻ Refresh Engine &amp; Models</button>
   </div>
   <details>
    <summary>Engine details</summary>
    <dl>
     <dt>Workspace</dt>
     <dd className="settings-path">{health?.workspace||'Checking…'}</dd>
     <dt>Local Whisper input</dt>
     <dd>{health?.voice_ready?'Installed':'Optional · use free Groq Voice for instant setup'}</dd>
    </dl>
   </details>
   <div id="session-settings-slot"/>
  </section>
  <details className="settings-updates"><summary>Updates &amp; delivery history</summary><p className="settings-help">Previous assistant notifications and delivery acknowledgements.</p>{children}</details>
 </div>;
}
