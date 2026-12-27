import StorageOverview from './StorageOverview.jsx';
import React,{useState,useEffect} from 'react';
const inputLabel={gemini:'Gemini Live',groq:'Groq transcription',local:'Local Whisper'};
export default function SettingsOverview({configuration,health,disabled,onConfigure,onReconnect,call,children}){
 const c=configuration;
 const [chatgptStatus,setChatgptStatus]=useState({connected:false,account:''}),[chatgptModels,setChatgptModels]=useState([]),[chatgptModel,setChatgptModel]=useState(()=>localStorage.getItem('pcva-chatgpt-model')||'auto');
 const [geminiStatus,setGeminiStatus]=useState({configured:false,persisted:false}),[geminiKey,setGeminiKey]=useState(''),[geminiRemember,setGeminiRemember]=useState(true),[geminiModel,setGeminiModel]=useState(()=>localStorage.getItem('pcva-gemini-model')||'gemini-2.5-flash');
 const [ollamaModels,setOllamaModels]=useState([]),[ollamaOnline,setOllamaOnline]=useState(false),[ollamaModel,setOllamaModel]=useState(()=>localStorage.getItem('pcva-ollama-model')||'qwen3:4b-instruct-2507-q4_K_M');
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[err,setErr]=useState('');

 async function refreshHub(){
  if(!call)return;
  const res=await Promise.allSettled([call('GET','/chatgpt/status'),call('GET','/gemini/status'),call('GET','/models')]);
  if(res[0].status==='fulfilled'){
   setChatgptStatus(res[0].value||{connected:false});
   if(res[0].value?.connected){
    try{const m=await call('GET','/chatgpt/models');setChatgptModels(m.models||[]);}catch{}
   }else setChatgptModels([]);
  }
  if(res[1].status==='fulfilled'){
   setGeminiStatus(res[1].value||{configured:false});
   setGeminiRemember(res[1].value?.persisted!==false);
  }
  if(res[2].status==='fulfilled'){
   setOllamaOnline(true);
   setOllamaModels(res[2].value?.models||[]);
  }else{
   setOllamaOnline(false);
   setOllamaModels([]);
  }
 }
 useEffect(()=>{refreshHub();},[]);

 async function act(fn,msg=''){
  setBusy(true);setErr('');setNotice('');
  try{await fn();if(msg)setNotice(msg);await refreshHub();}catch(e){setErr(e.message||String(e));}finally{setBusy(false);}
 }

 return <div className="settings-home">
  <section className="settings-intro"><span className="settings-eyebrow">YOUR WORKSPACE</span><h2>Settings &amp; AI Models Hub</h2><p>Manage your ChatGPT Plus subscription, Gemini API key, Local Ollama models, and voice settings in one unified place.</p></section>
  {err&&<p role="alert" className="error">{err}</p>}
  {notice&&<p role="status" className="settings-hub-notice">{notice}</p>}

  <section className="settings-primary" aria-label="Unified AI Models and Subscriptions">
   <div className="settings-card-heading">
    <div><span className="settings-section-icon" aria-hidden="true">✦</span><h3>AI Models &amp; Subscriptions Hub</h3><p>Choose the provider and model per conversation. Smart Auto can route between configured providers; Standalone keeps the selected provider.</p></div>
    <button className="secondary" disabled={busy||disabled} onClick={()=>act(async()=>{},'Refreshed provider connections and model catalogs.')}>↻ Refresh all models</button>
   </div>

   <div className="provider-hub-grid">
    <article className="provider-hub-card">
     <div className="provider-hub-header">
      <div><strong>1. ChatGPT Plus Subscription</strong><small>Primary for all chat, greetings &amp; teaching</small></div>
      <span className={'connection-badge '+(chatgptStatus.connected?'connected':'')}>{chatgptStatus.connected?'Connected'+(chatgptStatus.account?' · '+chatgptStatus.account:''):'Not connected'}</span>
     </div>
     <p className="provider-hub-desc">Link your ChatGPT Plus account via official OAuth. Used first for all conversations and educational explanations.</p>
     <label>Preferred ChatGPT model
      <select disabled={busy||disabled} value={chatgptModel} onChange={e=>{setChatgptModel(e.target.value);try{localStorage.setItem('pcva-chatgpt-model',e.target.value);}catch{}}}>
       <option value="auto">Automatic (best available account model)</option>
       {chatgptModels.map(m=><option key={m.slug} value={m.slug}>{m.display_name||m.slug}</option>)}
      </select>
     </label>
     <div className="row">
      <button disabled={busy||disabled} onClick={()=>act(async()=>{await call('POST','/chatgpt/login');},'ChatGPT Plus account connected successfully.')}>{chatgptStatus.connected?'Reconnect ChatGPT Plus':'Sign in with ChatGPT Plus'}</button>
      {chatgptStatus.connected&&<button className="secondary" disabled={busy||disabled} onClick={()=>act(async()=>{const m=await call('GET','/chatgpt/models');setChatgptModels(m.models||[]);},'Loaded models from your ChatGPT Plus account.')}>Load models</button>}
      {chatgptStatus.connected&&<button className="secondary" disabled={busy||disabled} onClick={()=>act(async()=>{await call('POST','/chatgpt/logout');},'Signed out of ChatGPT Plus.')}>Sign out</button>}
     </div>
    </article>

    <article className="provider-hub-card">
     <div className="provider-hub-header">
      <div><strong>2. Google Gemini API</strong><small>Cloud secondary &amp; Live voice</small></div>
      <span className={'connection-badge '+(geminiStatus.configured?'connected':'')}>{geminiStatus.configured?'API Key Saved':'Key needed'}</span>
     </div>
     <p className="provider-hub-desc">Paste your free or paid Gemini API key from Google AI Studio for cloud failover and native Live voice.</p>
     <label>Gemini API key
      <input type="password" autoComplete="off" disabled={busy||disabled} value={geminiKey} onChange={e=>setGeminiKey(e.target.value)} placeholder={geminiStatus.configured?'Key already saved — paste a new key to replace':'Paste your Gemini API key here'}/>
     </label>
     <label>Preferred Gemini chat model
      <select disabled={busy||disabled} value={geminiModel} onChange={e=>{setGeminiModel(e.target.value);try{localStorage.setItem('pcva-gemini-model',e.target.value);}catch{}}}>
       <option value="gemini-2.5-flash">gemini-2.5-flash (Default · Auto-Recovers on 404)</option>
       <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Current Free Tier · Fast &amp; Low Quota)</option>
       <option value="gemini-3.8-flash">gemini-3.8-flash (Current Generation · Fast &amp; Capable)</option>
       <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (High-Throughput Lite)</option>
       <option value="gemini-flash-latest">gemini-flash-latest (Auto-Updated Latest Flash)</option>
       <option value="gemini-2.0-flash">gemini-2.0-flash</option>
       <option value="gemini-2.5-flash-lite">gemini-2.5-flash-lite (Legacy 2.5 Lite)</option>
      </select>
     </label>
     <label className="check"><input type="checkbox" disabled={busy||disabled} checked={geminiRemember} onChange={e=>setGeminiRemember(e.target.checked)}/> Remember key with Windows encryption</label>
     <div className="row">
      <button disabled={busy||disabled||!geminiKey.trim()} onClick={()=>act(async()=>{await call('POST','/speech-output/key',{provider:'gemini',key:geminiKey.trim(),remember:geminiRemember});setGeminiKey('');},'Gemini API key saved and encrypted.')}>Save Gemini key</button>
      {geminiStatus.configured&&<button className="secondary" disabled={busy||disabled} onClick={()=>act(async()=>{await call('POST','/gemini/clear');},'Removed saved Gemini key.')}>Remove key</button>}
     </div>
    </article>

    <article className="provider-hub-card">
     <div className="provider-hub-header">
      <div><strong>3. Local LLM (Ollama · RX 580 8GB)</strong><small>Strictly offline-only fallback</small></div>
      <span className={'connection-badge '+(ollamaOnline?'connected':'')}>{ollamaOnline?`Online (${ollamaModels.length} models)`:'Ollama offline'}</span>
     </div>
     <p className="provider-hub-desc">Reserved strictly for offline work when both ChatGPT Plus and Gemini are unreachable (4096 context tuned for 8GB VRAM).</p>
     <label>Preferred Local Ollama model
      <select disabled={busy||disabled} value={ollamaModel} onChange={e=>{setOllamaModel(e.target.value);try{localStorage.getItem('pcva-ollama-model',e.target.value);}catch{}}}>
       {[...new Set([ollamaModel,'qwen3:4b-instruct-2507-q4_K_M',...ollamaModels])].map(m=><option key={m} value={m}>{m}</option>)}
      </select>
     </label>
     <div className="row">
      <button className="secondary" disabled={busy||disabled} onClick={()=>act(async()=>{const r=await call('GET','/models');setOllamaModels(r.models||[]);},'Refreshed installed Ollama models.')}>Scan local Ollama models</button>
     </div>
    </article>
   </div>
  </section>

  <section className="settings-primary" aria-label="Assistant configuration"><div className="settings-card-heading"><div><span className="settings-section-icon" aria-hidden="true">◈</span><h3>Voice &amp; intelligence</h3><p>Calls use the provider/model selected in their conversation. Configure separate recognition and speech output in Conversation tools.</p></div><button disabled={disabled} onClick={onConfigure}>Configure call audio</button></div><dl className="settings-summary"><div><dt>Voice input</dt><dd>{inputLabel[c.input]||c.input}</dd></div><div><dt>Reasoning</dt><dd>{c.reasoning}</dd></div><div><dt>Voice output</dt><dd>{c.output.provider==='live'?'Gemini Live':c.output.provider==='piper'?'Piper · Local':c.output.provider}</dd></div><div><dt>Reply language</dt><dd>{c.output.language}</dd></div></dl>{disabled&&<p role="status">End the active session before changing your assistant.</p>}<small>Conversation tools contain the current call audio settings. Account credentials above are shared automatically.</small></section>
  <StorageOverview call={call}/>
  <section className="settings-secondary" aria-label="Connection and session"><div className="settings-card-heading"><div><h3>Connection &amp; session</h3><p>Check the engine and your active setup.</p></div><span className={'connection-badge '+(health?'connected':'')}>{health?'Engine connected':'Connecting'}</span></div>{!health&&<button onClick={onReconnect} disabled={disabled}>Reconnect engine</button>}<details><summary>Engine details</summary><dl><dt>Workspace</dt><dd className="settings-path">{health?.workspace||'Checking…'}</dd><dt>Local Whisper input</dt><dd>{health?.voice_ready?'Installed':'Optional · separate from Piper output'}</dd></dl></details><div id="session-settings-slot"/></section><details className="settings-updates"><summary>Updates &amp; delivery history</summary><p className="settings-help">Previous assistant notifications and delivery acknowledgements.</p>{children}</details>
 </div>;
}
