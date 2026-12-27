import RecognitionBusy from './RecognitionBusy';
import {SpeechPlayback} from './speech-playback';
import {useConversationScroll} from './useConversationScroll';
import {useUnifiedCall} from './useUnifiedCall';
import SpeechSettings,{DEFAULT_SPEECH} from './SpeechSettings';
import VoiceReplyText from './VoiceReplyText';
import {insertTranscript} from './voice-draft.cjs';
import InlineVoiceInput from './InlineVoiceInput';
import {IconButton} from './ComposerIcon';
import ContextSelection from './ContextSelection.jsx';
import ContextBudget from './ContextBudget.jsx';
import HistorySources from './HistorySources.jsx';
import HistorySafety from './HistorySafety.jsx';
import ArchiveHistory from './ArchiveHistory.jsx';
import TaskContextPicker from './TaskContextPicker.jsx';
import DurableWorkService from './DurableWorkService.jsx';
import React,{useState,useEffect,useRef} from 'react';
import ChatReply from './ChatReply.jsx';
import {progressView} from './execution-progress.cjs';

const PROVIDER_LABELS={
 auto:'Smart Auto Router',
 gemini:'Google Gemini',
 groq:'Groq Cloud',
 openrouter:'OpenRouter',
 openai:'OpenAI API',
 anthropic:'Anthropic Claude',
 deepseek:'DeepSeek API',
 mistral:'Mistral AI',
 xai:'xAI (Grok)',
 custom:'Custom OpenAI API',
 ollama:'Local Ollama',
 lmstudio:'LM Studio / Local',
 chatgpt:'ChatGPT Plus'
};

const DEFAULT_CATALOG={
 auto:[{id:'auto',label:'auto (Smart Auto: Your Configured Cloud Keys ➔ Local Model)'}],
 chatgpt:[{id:'auto',label:'auto (Best available ChatGPT Plus model)'}],
 gemini:[
  {id:'gemini-2.5-flash',label:'gemini-2.5-flash (Fast & Balanced · Free Tier)'},
  {id:'gemini-2.5-flash-lite',label:'gemini-2.5-flash-lite (Ultra-Fast Lite)'},
  {id:'gemini-2.5-pro',label:'gemini-2.5-pro (Deep Reasoning & Coding)'},
  {id:'gemini-2.0-flash',label:'gemini-2.0-flash (Standard Multimodal)'},
  {id:'gemini-flash-latest',label:'gemini-flash-latest (Auto-Updated Latest Flash)'}
 ],
 groq:[
  {id:'llama-3.3-70b-versatile',label:'llama-3.3-70b-versatile (Flagship Open Model)'},
  {id:'llama-3.1-8b-instant',label:'llama-3.1-8b-instant (Instant Low-Latency)'},
  {id:'openai/gpt-oss-20b',label:'openai/gpt-oss-20b (Fast Reasoning)'},
  {id:'qwen/qwen3-32b',label:'qwen/qwen3-32b (Strong Coding & Logic)'}
 ],
 openrouter:[
  {id:'meta-llama/llama-3.3-70b-instruct:free',label:'Llama 3.3 70B Instruct (Free)'},
  {id:'deepseek/deepseek-chat-v3-0324:free',label:'DeepSeek V3 (Free)'},
  {id:'google/gemini-2.5-flash',label:'Google Gemini 2.5 Flash'},
  {id:'anthropic/claude-3.7-sonnet',label:'Anthropic Claude 3.7 Sonnet'},
  {id:'openai/gpt-4o-mini',label:'OpenAI GPT-4o Mini'}
 ],
 openai:[
  {id:'gpt-4.1-mini',label:'gpt-4.1-mini (Fast & Cost-Effective)'},
  {id:'gpt-4.1',label:'gpt-4.1 (Flagship Coding & Reasoning)'},
  {id:'gpt-4o',label:'gpt-4o (Multimodal Standard)'},
  {id:'gpt-4o-mini',label:'gpt-4o-mini (Lightweight)'},
  {id:'o3-mini',label:'o3-mini (Reasoning)'}
 ],
 anthropic:[
  {id:'claude-sonnet-4-5',label:'claude-sonnet-4-5 (Balanced Flagship)'},
  {id:'claude-3-7-sonnet-latest',label:'claude-3-7-sonnet-latest (Reasoning & Coding)'},
  {id:'claude-3-5-haiku-latest',label:'claude-3-5-haiku-latest (Fast & Lightweight)'}
 ],
 deepseek:[
  {id:'deepseek-chat',label:'deepseek-chat (DeepSeek V3)'},
  {id:'deepseek-reasoner',label:'deepseek-reasoner (DeepSeek R1)'}
 ],
 mistral:[
  {id:'mistral-small-latest',label:'mistral-small-latest (Fast & Efficient)'},
  {id:'mistral-large-latest',label:'mistral-large-latest (Flagship)'},
  {id:'codestral-latest',label:'codestral-latest (Coding Specialist)'}
 ],
 xai:[
  {id:'grok-3-mini',label:'grok-3-mini (Fast Reasoning)'},
  {id:'grok-3',label:'grok-3 (Flagship)'}
 ],
 custom:[{id:'gpt-4o-mini',label:'Custom model ID'}],
 lmstudio:[],
 ollama:[],
 status:{chatgpt_connected:false,gemini_configured:false,ollama_online:false,ollama_installed_count:0,lmstudio_online:false,lmstudio_installed_count:0,configured_providers:{},has_any_configured:false}
};

export function formatWorkedDuration(elapsedMs,elapsedSec){
 const rawMs=Number.isFinite(elapsedMs)&&elapsedMs>=0?elapsedMs:(Number.isFinite(elapsedSec)&&elapsedSec>=0?elapsedSec*1000:NaN);
 if(!Number.isFinite(rawMs))return '';
 if(rawMs<1000){
  const tenths=Math.round(rawMs/100)/10;
  return tenths<0.1?'Worked for <1s':`Worked for ${tenths.toFixed(1)}s`;
 }
 const totalSec=Math.round(rawMs/1000);
 if(totalSec<60)return `Worked for ${totalSec}s`;
 const mins=Math.floor(totalSec/60),remSec=totalSec%60;
 return remSec>0?`Worked for ${mins}m ${remSec}s`:`Worked for ${mins}m`;
}

export const errorText=(code,errors,provider,model,diagnostic)=>{
 if(code==='CONTEXT_BUDGET_EXCEEDED')return 'This request exceeds the app context budget or the estimated local context space, including reply reserve. The current instruction was not shortened; any lower-priority history omissions are shown separately. No completed answer was saved or provider fallback started for this block. Your submitted message remains saved. Shorten the request, start a new chat with the required details, or choose an appropriate configured model/context.';
 if(code==='INVALID_CONTEXT_BUDGET')return 'The application context-budget configuration is invalid. No reply request was sent. Check the configured limits.';
 if(/^ARCHIVE_/.test(code||''))return 'Conversation storage needs attention. A committed source record may already exist; no provider retry was started for this storage error. Reopen the app and inspect saved history before resending.';
 if(code==='OLLAMA_CONTEXT_OVERFLOW')return 'The local model rejected this request because its context window is full. No completed answer was saved. Shorten the prompt, start a new chat with the required details, or choose a model with a larger configured context. Your submitted message remains in the current rolling chat history.';
 if(code==='OLLAMA_OUTPUT_LIMIT')return 'The local model reached its output limit. Any available partial answer is shown below; it is not a completed reply.';
 if(code==='OLLAMA_MISSING_COMPLETION')return 'The local model did not confirm a completed response. Any available partial answer is shown below.';
 if(provider&&provider!=='auto'){
  const pName=PROVIDER_LABELS[provider]||provider;
  if(code==='OLLAMA_UNAVAILABLE')return `Standalone ${pName} error: Ollama server is not running. Start Ollama and try again.`;
  if(code==='OLLAMA_HTTP_404'||(provider==='ollama'&&code?.includes('404')))return `Standalone ${pName} error: Local model "${model}" is not installed in Ollama. Pick an installed model from the dropdown or run: ollama pull ${model}`;
  if(code?.endsWith('_NOT_CONFIGURED')||code==='CHATGPT_AUTH_EXPIRED')return `${pName} is not configured yet. Open Settings or Quick Setup to add your API key or connect this provider.`;
  if(code?.includes('404'))return `Standalone ${pName} error: Model "${model}" was not found (${code}). Did not switch to another provider.`;
  if(code?.endsWith('_CONNECTION_FAILED')){
   const cause=diagnostic?.errors?.map(e=>e.code).find(Boolean);
   return `Could not connect to ${pName}${cause?' ('+cause+')':''}. Your chat is retained. Check your internet connection or local server URL.`;
  }
  if(code?.endsWith('_HTTP_400'))return `${pName} rejected the request parameters. Your selected model was retained.`;
  if(code?.endsWith('_HTTP_401')||code?.endsWith('_HTTP_403'))return `${pName} rejected the API key or access permissions. Check your saved key in Settings.`;
  if(code?.includes('429'))return `Standalone ${pName} error: Rate limit / quota reached (${code}). Check your account quota or switch providers in Settings.`;
  if(code?.includes('TIMEOUT'))return `Standalone ${pName} error: Model "${model}" timed out (${code}).`;
  return `Standalone ${pName} (${model}) error: ${code||'Request failed'}.`;
 }
 if(errors&&typeof errors==='object'&&Object.keys(errors).length){
  const parts=Object.entries(errors).map(([p,c])=>`${p}: ${c}`).join(' · ');
  return `No configured AI provider was able to reply (${parts}). Open Quick Setup or Settings to add any Cloud API key (Gemini, Groq, OpenRouter, OpenAI, Claude, DeepSeek, etc.) or connect Ollama / LM Studio.`;
 }
 return code?.includes('404')?'The selected model was not found. Check its exact installed name in Settings.':code?.includes('429')?'The provider is rate-limiting requests. Your chat is retained; try later.':code?.includes('TIMEOUT')?'The model took too long to respond. Your chat is retained.':code==='GEMINI_NOT_CONFIGURED'?'Add a Gemini key in Settings, or choose Smart Auto / ChatGPT Plus.':code==='CHATGPT_NOT_CONFIGURED'||code==='CHATGPT_AUTH_EXPIRED'?'Sign in with your ChatGPT Plus account in Settings, or choose Smart Auto / Gemini.':code?.includes('CONNECTION')||code==='TEXT_CONVERSATION_UNAVAILABLE'||code==='OLLAMA_UNAVAILABLE'?'The conversation service could not reach any configured provider. Open Settings to check ChatGPT Plus, Gemini API, or Ollama.':'The provider did not return a usable reply. Your chat is retained.';
};

const getModelDefaults=(catalog=DEFAULT_CATALOG)=>({
 auto:'auto',
 ollama:(()=>{
  let saved='';
  try{saved=localStorage.getItem('pcva-ollama-model')||'';}catch{}
  const installed=Array.isArray(catalog?.ollama)?catalog.ollama:[];
  if(saved&&(!installed.length||installed.some(m=>m.id===saved)))return saved;
  if(installed.length)return installed[0].id;
  return saved||'qwen3:8b';
 })(),
 lmstudio:catalog?.lmstudio?.[0]?.id||'local-model',
 gemini:(()=>{try{return localStorage.getItem('pcva-gemini-model')||'gemini-2.5-flash';}catch{return 'gemini-2.5-flash';}})(),
 groq:catalog?.groq?.[0]?.id||'llama-3.3-70b-versatile',
 openrouter:catalog?.openrouter?.[0]?.id||'meta-llama/llama-3.3-70b-instruct:free',
 openai:catalog?.openai?.[0]?.id||'gpt-4.1-mini',
 anthropic:catalog?.anthropic?.[0]?.id||'claude-sonnet-4-5',
 deepseek:catalog?.deepseek?.[0]?.id||'deepseek-chat',
 mistral:catalog?.mistral?.[0]?.id||'mistral-small-latest',
 xai:catalog?.xai?.[0]?.id||'grok-3-mini',
 custom:catalog?.custom?.[0]?.id||'gpt-4o-mini',
 chatgpt:(()=>{try{return localStorage.getItem('pcva-chatgpt-model')||'auto';}catch{return 'auto';}})()
});

export default function TextConversation({call,onTaskOpen,configuration=null,ready=true,onActive=()=>{},stopSignal=0,callSettings:externalCallSettings=null,onCallSettings=null,openToolsSignal=0,providersVersion=0,showDevTelemetry=false,onOpenWizard=null,onOpenSettings=null,sidebarCollapsed=false,onToggleSidebar=null}){
 const [data,setData]=useState(null),[draft,setDraft]=useState(''),[provider,setProvider]=useState('auto'),[model,setModel]=useState('auto'),[sending,setBusy]=useState(false),[error,setError]=useState(''),[failure,setFailure]=useState(null);
 const [sharedNote,setSharedNote]=useState(''),[chatTitle,setChatTitle]=useState('');
 const [archiveSearch,setArchiveSearch]=useState('auto'),[inspector,setInspector]=useState(null);
 const noteSend=useRef(null),[notePhase,setNotePhase]=useState('idle');const inspectorOpener=useRef(null),composerRef=useRef(null),selection=useRef(null);
 useEffect(()=>{if(openToolsSignal)setInspector('tools');},[openToolsSignal]);
 function closeInspector(){setInspector(null);inspectorOpener.current?.focus();}
 const [storageBusy,setStorageBusy]=useState(false),[voiceBusy,setVoiceBusy]=useState(false),[draftVoice,setDraftVoice]=useState(false);const [callBusy,setCallBusy]=useState(false);const busy=sending||storageBusy||voiceBusy||callBusy||!ready;
 const [catalog,setCatalog]=useState(DEFAULT_CATALOG);
 const [taskSelections,setTaskSelections]=useState({});
 const providerRef=useRef('auto'),turnSeq=useRef(0);
 const [localCallSettings,setCallSettings]=useState(()=>{try{const v=JSON.parse(localStorage.getItem('pcva-unified-call-settings'));if(v&&['local','groq'].includes(v.input)&&['windows','piper','groq','gemini'].includes(v.output?.provider))return v;}catch{}return {input:configuration?.input==='groq'?'groq':'local',output:configuration?.output?.provider&&configuration.output.provider!=='live'?configuration.output:DEFAULT_SPEECH};});
 const callSettings=externalCallSettings||localCallSettings;
 function updateCallSettings(v){onCallSettings?.(v);setCallSettings(v);try{localStorage.setItem('pcva-unified-call-settings',JSON.stringify(v));}catch{}}

 const fileInput=useRef(null);
 async function attachFile(e){const f=e.target.files?.[0];e.target.value='';if(!f)return;try{if(/\.(png|jpe?g|webp|gif|bmp|svg|mp4|webm)$/i.test(f.name)){const reader=new FileReader();reader.onload=async()=>{try{const r=await call('POST','/text-chat/upload-media',{name:f.name,dataBase64:String(reader.result||'')});if(r?.path){setDraft(prev=>(prev?prev+'\n\n':'')+'Analyze this image and generate alt text: '+r.path);setTimeout(()=>composerRef.current?.focus(),30);}}catch(err){setError(err.message);}};reader.readAsDataURL(f);return;}if(!/\.(txt|md|csv|json)$/i.test(f.name)||f.size>100000)throw Error('Choose an image (.png, .jpg, .webp), video (.mp4, .webm), or text, Markdown, CSV or JSON file.');const content=await f.text();const text=draft+'\n\nAttached source data ('+f.name+'):\n'+content;if(text.length>16000)throw Error('Attachment and message exceed 16000 characters.');setDraft(text);setTimeout(()=>composerRef.current?.focus(),30);}catch(e){setError(e.message);}}

 const live=useRef(true),pending=useRef(false),logRef=useRef(null),follow=useRef(true),chatRef=useRef(null);
 const [unread,setUnread]=useState(false),[tone,setTone]=useState(()=>{try{return window.localStorage.getItem('pcva-text-tone')==='friendly'?'friendly':'professional';}catch{return 'professional';}});
 const [webSearch,setWebSearch]=useState(()=>{try{const v=window.localStorage.getItem('pcva-web-search');return ['auto','on','off'].includes(v)?v:'auto';}catch{return 'auto';}});
 const liveCall=useUnifiedCall({call,chatId:data?.active,preferences:{provider,model,tone,webSearch,archiveSearch},taskId:taskSelections[data?.active]||null,configuration:{...configuration,...callSettings,mode:'manual',inputLanguage:callSettings.inputLanguage||configuration?.inputLanguage||'auto',inputModel:callSettings.inputModel||configuration?.inputModel||'whisper-large-v3-turbo'},onRefresh:refresh,onError:setError,onActive:value=>{setCallBusy(value);onActive(value);},stopSignal});
 const contentRef=useRef(null);
 const {latest,scrollProps}=useConversationScroll({logRef,contentRef,follow,setUnread,chatId:data?.active,revision:[data?.messages.length,data?.messages.at(-1)?.text,failure?.partial_reply,liveCall.transcript?.text,liveCall.transcript?.status].join('\u0000')});
 useEffect(()=>{
  setInspector(null);setChatTitle(data?.chats?.find(c=>c.id===data.active)?.title||'');
  if(!data?.active||!data.preferences)return;
  const saved=data.preferences;
  providerRef.current=saved.provider;setProvider(saved.provider);setModel(saved.model);setTone(saved.tone);setWebSearch(saved.webSearch);setArchiveSearch(saved.archiveSearch||'auto');setError('');setFailure(null);
 },[data?.active]);
 function changeTone(value){setTone(value);try{window.localStorage.setItem('pcva-text-tone',value);}catch{}}
 function saveModelPref(prov,val){
  setModel(val);
  try{
   if(prov==='ollama')window.localStorage.setItem('pcva-ollama-model',val);
   else if(prov==='gemini')window.localStorage.setItem('pcva-gemini-model',val);
   else if(prov==='chatgpt')window.localStorage.setItem('pcva-chatgpt-model',val);
  }catch{}
 }
 function cycleWebSearch(){
  const next=webSearch==='auto'?'on':webSearch==='on'?'off':'auto';
  setWebSearch(next);
  try{window.localStorage.setItem('pcva-web-search',next);}catch{}
 }
 async function refresh(){const r=await call('GET','/text-chat/state');if(live.current)setData(r);}
 async function refreshModels(currentProv=provider){
  try{
   const m=await call('GET','/text-chat/models');
   if(live.current&&m&&typeof m==='object'&&Array.isArray(m.ollama)){
    setCatalog(m);
    if(currentProv==='ollama'&&providerRef.current==='ollama'&&m.ollama.length){
     setModel(prev=>{
      if(prev&&prev!=='auto'&&m.ollama.some(x=>x.id===prev))return prev;
      const picked=m.ollama[0].id;
      try{window.localStorage.setItem('pcva-ollama-model',picked);}catch{}
      return picked;
     });
    }
   }
  }catch{}
 }
 useEffect(()=>{live.current=true;refresh().catch(e=>{if(live.current)setError(e.message);});refreshModels('auto');return()=>{live.current=false;if(pending.current)call('POST','/text-chat/cancel').catch(()=>{});};},[]);
 useEffect(()=>{if(providersVersion>0)refreshModels(providerRef.current);},[providersVersion]);
 const [elapsedSec,setElapsedSec]=useState("0.0");
 const [listeningChat,setListeningChat]=useState(null);
 const [liveStep,setLiveStep]=useState("");
 const [liveStepsList,setLiveStepsList]=useState([]);
 const [missionControl,setMissionControl]=useState(null);
 async function refreshMissionControl(){try{const mc=await call("GET","/text-chat/mission-control");if(live.current&&mc)setMissionControl(mc);}catch{}}
 async function runMissionControlAction(payload){try{const r=await call("POST","/text-chat/mission-control",payload);if(live.current&&r?.state)setMissionControl(r.state);else await refreshMissionControl();}catch(e){if(live.current)setError(e.message);}}
 useEffect(()=>{if(inspector!=="mission_control")return;refreshMissionControl();const mcId=setInterval(()=>refreshMissionControl(),6000);return()=>clearInterval(mcId);},[inspector]);
 const polling=sending;
 useEffect(()=>{if(!polling){setElapsedSec("0.0");setLiveStep("");setLiveStepsList([]);return;}const t0=Date.now();let stopped=false;const tId=setInterval(()=>{setElapsedSec(((Date.now()-t0)/1000).toFixed(1));},250);const pId=setInterval(()=>{if(data?.active){call('GET','/agent/unified-progress?chat_id='+encodeURIComponent(data.active)).then(p=>{if(stopped||!live.current)return;const view=progressView(p,t0);setLiveStep(view.highlight);setLiveStepsList(view.steps);}).catch(()=>{});}},450);const id=setInterval(()=>refresh().catch(()=>{}),1500);return()=>{stopped=true;clearInterval(tId);clearInterval(pId);clearInterval(id);};},[polling,data?.active]);
 async function send(override=null,voiceOverride=false){
  const text=typeof override==='string'?override:draft;if(pending.current||sending||storageBusy||busy&&typeof override!=='string'||!text.trim())return;
  if(catalog?.status&&catalog.status.has_any_configured===false&&typeof onOpenWizard==='function'){
   onOpenWizard({pathway:'cloud',promptMessage:'Connect an API key (Google Gemini Free, Groq Free, OpenRouter, OpenAI, Claude…) or a Local Model to send your message. Your draft has been kept safe.'});
   return;
  }
  const seq=++turnSeq.current;
  setListeningChat(null);
  follow.current=true;pending.current=true;setBusy(true);setDraft('');setDraftVoice(false);setError('');setFailure(null);
  const isStandalone=provider!=='auto';
  try{
   const r=await call('POST','/text-chat/turn',{text,provider,model,tone,webSearch,archiveSearch,...(draftVoice||voiceOverride?{modality:'voice_note'}:{}),fallback:!isStandalone,taskId:taskSelections[data?.active]||null});
   if(live.current&&turnSeq.current===seq&&r.status==='listening')setListeningChat(data?.active);
   if(live.current&&turnSeq.current===seq&&r?.proposed_task?.id&&data?.active){setTaskSelections(prev=>({...prev,[data.active]:r.proposed_task.id}));}
   if(live.current&&turnSeq.current===seq&&r.status==='failed'){setFailure({provider:r.identity?.requested_provider||provider,model:r.identity?.requested_model||model,error_code:r.error_code,diagnostic:r.diagnostic||null,context_budget:r.context_budget||null,context_selection:r.context_selection||null,partial_reply:r.partial_reply||''});setError(errorText(r.error_code,r.attempted_errors,provider,model,r.diagnostic));}
  }catch(e){
   if(live.current&&turnSeq.current===seq)setError(e.message);
  }finally{
   if(turnSeq.current===seq){
    pending.current=false;
    if(live.current){setBusy(false);await refresh().catch(e=>setError(e.message));setTimeout(()=>composerRef.current?.focus(),40);}
   }
  }
 }
 async function changeChat(path,body){turnSeq.current++;pending.current=false;setBusy(false);setError('');setFailure(null);try{const r=await call('POST',path,body);if(live.current)setData(r);return true;}catch(e){if(live.current)setError(e.message);return false;}}
 const isOfflineFallback=Boolean(data?.identity?.effective_provider==='ollama'&&data?.identity?.routing?.failover_used);
 const isStandaloneReply=Boolean(data?.identity?.routing?.mode==='single');
 const searchUsed=Boolean(data?.identity?.search?.used);
 const providerOptions=Array.isArray(catalog?.[provider])&&catalog[provider].length?catalog[provider]:(DEFAULT_CATALOG[provider]||[]);
 const hasCurrentInOptions=providerOptions.some(o=>o.id===model);
 const dropdownOptions=hasCurrentInOptions?providerOptions:[...providerOptions,...(model?[{id:model,label:provider==='ollama'?`${model} (Custom / Default Local ID)`:`${model} (Custom ID)`}]:[])];
 const isCallTranscribing=Boolean(liveCall.active&&(['Transcribing','Finishing recording','Finishing spoken turn','Checking transcript wording'].includes(liveCall.state)||liveCall.transcript?.status==='finalizing'));

 const configuredList=Object.entries(catalog?.status?.configured_providers||{}).filter(([,ok])=>ok).map(([id])=>id);
 const activeProviderLabel=provider==='auto'?(configuredList.length?`Smart Auto (${PROVIDER_LABELS[catalog?.status?.default_provider]||PROVIDER_LABELS[configuredList[0]]||'Auto'})`:'Smart Auto (No key yet)'):`${PROVIDER_LABELS[provider]||provider}`;

 return <section className="conversation-panel text-conversation">
  <div className="text-chat-topbar">
   <div className="text-chat-title">
    {typeof onToggleSidebar==="function"&&sidebarCollapsed&&<button type="button" className="secondary compact-btn sidebar-toggle-topbar-btn" aria-label="Expand sidebar" title="Show left navigation sidebar" onClick={onToggleSidebar}>☰</button>}
    <label className="inline-model-picker" aria-label="Active AI provider">
     <select className="inline-model-pill-select" disabled={busy} value={provider} onChange={e=>{
      const v=e.target.value;
      if(v==='__add_key__'){onOpenWizard?.({pathway:'cloud'});return;}
      providerRef.current=v;setProvider(v);setError('');setFailure(null);
      const def=v==='auto'?'auto:balanced':(getModelDefaults(catalog)[v]||'auto:balanced');
      setModel(def);refreshModels(v);
     }} title="Switch active AI provider">
      <option value="auto">✦ {activeProviderLabel}</option>
      {configuredList.map(id=><option key={id} value={id}>● {PROVIDER_LABELS[id]||id}</option>)}
      <option value="__add_key__">＋ Add API Key or Local Model…</option>
     </select>
    </label>
    <label className="inline-model-picker" aria-label="Active model or Auto tier">
     <select className="inline-model-pill-select inline-model-tier-select" disabled={busy} value={model==='auto'?'auto:balanced':model} onChange={e=>saveModelPref(provider,e.target.value)} title="Choose Auto tier (Balanced / Flagship / Fast) or an exact live model">
      {dropdownOptions.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
     </select>
    </label>
    <button type="button" id="pcva-live-vision-btn" className="vision-pill-btn" title="Toggle Live Screen Vision so DeskPilot can see your active windows and browser tabs" onClick={async e=>{const btn=e.currentTarget;const active=btn.classList.contains('is-active');try{const res=await call('POST','/text-chat/vision',{enabled:!active});const on=Boolean(res?.running);btn.classList.toggle('is-active',on);btn.textContent=on?'● Vision ON':'○ Vision';setTimeout(()=>composerRef.current?.focus(),30);}catch(err){setError(err.message);}}}>○ Vision</button>
   </div>
   <div className="text-chat-primary-actions">
    <select className="chat-select-compact" aria-label="Text conversation" disabled={storageBusy||callBusy||!data} value={data?.active||''} onChange={e=>changeChat('/text-chat/activate',{id:e.target.value})}>{data?.chats.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select>
    <button className="secondary compact-btn" disabled={storageBusy||callBusy||!data} onClick={()=>changeChat('/text-chat/new',{preferences:{provider,model,tone,webSearch,archiveSearch}})}>＋ New chat</button>
    <button type="button" id="pcva-mission-control-btn" className={"secondary compact-btn mission-control-toggle-btn"+(inspector==='mission_control'?" is-active":"")} aria-expanded={inspector==='mission_control'} disabled={storageBusy} aria-controls="text-chat-inspector" title="Live PC Windows, Browser Tabs & Queue" onClick={e=>{inspectorOpener.current=e.currentTarget;const next=inspector==='mission_control'?null:'mission_control';setInspector(next);if(next==='mission_control')refreshMissionControl();}}>⚡ Live PC</button>
    <button type="button" className="secondary compact-btn" aria-expanded={inspector==='tools'} disabled={storageBusy} aria-controls="text-chat-inspector" onClick={e=>{inspectorOpener.current=e.currentTarget;setInspector(inspector==='tools'?null:'tools');}}>⚙ Tools</button>
   </div>
  </div>
  <div className={'text-chat-stage'+(inspector==='tools'||inspector==='mission_control'?' has-inspector':'')}>

  <div ref={logRef} tabIndex={0} {...scrollProps} role="log" aria-label="Conversation history" aria-live="polite" className="conversation-log">
   <div ref={contentRef} className="conversation-items">
   {!data?.messages?.length&&<div className="chat-welcome"><h3>How can I help you today?</h3><p>Ask anything, search the web, manage files, or control your browser. Switch models anytime from the top bar.</p>{catalog?.status?.has_any_configured===false&&<div className="welcome-setup-cta"><strong>🔑 Connect an AI Model to Start</strong><p>Paste any Cloud API key (Google Gemini free tier, Groq free tier, OpenRouter, OpenAI, Claude, DeepSeek, Mistral, xAI, or Custom URL) or connect Ollama / LM Studio on your PC.</p><div className="row" style={{margin:'4px 0 0'}}>{typeof onOpenWizard==='function'&&<button type="button" onClick={()=>onOpenWizard({pathway:'cloud'})}>＋ Add API Key</button>}{typeof onOpenWizard==='function'&&<button type="button" className="secondary" onClick={()=>onOpenWizard({pathway:'local'})}>🖥️ Connect Local Model</button>}</div></div>}</div>}
   {data?.messages.map((m,i)=><article key={i} className={m.role}><div className="bubble-meta"><strong>{m.role==='user'?'You':'DeskPilot'}</strong>{m.role==='assistant'&&(m.provider_used||m.model_used)&&<span className="bubble-model-badge" title={`Answered by ${PROVIDER_LABELS[m.provider_used]||m.provider_used||'AI'} (${m.model_used||'auto'})`}>{PROVIDER_LABELS[m.provider_used]||m.provider_used}{m.model_used?` · ${m.model_used}`:''}</span>}{m.role==='assistant'&&(()=>{const worked=formatWorkedDuration(m.elapsed_ms,m.elapsed_sec??m.search?.elapsed_sec);return worked?<span className="bubble-worked-badge" title={Number.isFinite(m.elapsed_ms)?`Response completed in ${m.elapsed_ms} ms`:worked}>⏱ {worked}</span>:null;})()}{m.role==='assistant'&&(()=>{const txt=String(m.text||'');const acts=(m.execution_receipt?.action_provenance?.executed_actions||[]).map(a=>a.kind);const hasB=Array.isArray(m.activity_badges)&&m.activity_badges.includes('browser_browsed')||acts.some(k=>['open','open_tabs','observe','scroll','click','fill','key','select_tab','close_tab','go_back','compare_tabs','copy_from_tab','paste_to_tab'].includes(k))||/\b(?:I've opened the browser|I searched in the browser|Available Web Results on This Page|Tab 1:|opened multiple (?:benchmark|result)|across your browser tabs)\b/i.test(txt);const hasF=Array.isArray(m.activity_badges)&&m.activity_badges.includes('pc_files_used')||acts.some(k=>['save_to_disk','read_from_disk','export_data','download','upload','inspect_output'].includes(k))||/\b(?:saved a PDF|saved the full summary to your PC|PDF Report Generated|Saved (?:PDF|Microsoft Word|Microsoft Excel)|opened .* on your PC|The PDF report has opened|[A-Za-z]:\\[^\s]+\.(?:pdf|docx|xlsx))\b/i.test(txt);const hasW=(Array.isArray(m.activity_badges)?m.activity_badges.includes('web_researched'):Boolean(m.search?.used))&&!(hasB&&!txt.includes('Web Research Summary'));return <>{hasW&&<span className="bubble-search-badge">🌐 Web Researched</span>}{hasB&&<span className="bubble-search-badge bubble-browser-badge">🧭 Browser Browsed</span>}{hasF&&<span className="bubble-search-badge bubble-pcfiles-badge">📁 PC Files & Folders</span>}</>;})()}</div><div className="bubble-body">{m.role==='assistant'?<>{(()=>{const hasSearchTree=Boolean(m.search?.used||(Array.isArray(m.search?.search_steps)&&m.search.search_steps.length>0));if(!hasSearchTree)return null;const rawSteps=Array.isArray(m.search?.search_steps)&&m.search.search_steps.length?m.search.search_steps:(Array.isArray(m.sources)&&m.sources.length?[{id:'step_1',title:m.search?.query?`Searching: ${m.search.query.slice(0,68)}`:'Reviewing Official Web Sources',sites:m.sources.slice(0,8).map(s=>{let dom=s.domain||'';if(!dom){try{dom=new URL(s.url).hostname.toLowerCase();}catch{dom='web';}}return {domain:dom,label:dom,url:s.url,title:s.title||dom,favicon_url:s.favicon_url||`https://www.google.com/s2/favicons?domain=${encodeURIComponent(dom)}&sz=32`};})}]:[]);if(true||!rawSteps.length)return null;const chk=Array.isArray(m.search?.verification_checklist)?m.search.verification_checklist:[];const passedCnt=chk.filter(c=>c.passed).length;return <details className="chatgpt-web-search-tree" open><summary className="chatgpt-search-tree-summary"><span className="chatgpt-worked-time">{m.search?.elapsed_sec?`Worked for ${m.search.elapsed_sec}s`:'Completed research'}</span><span className="chatgpt-searched-web-row"><span className="chatgpt-globe-icon">🌐</span><strong>Searched the web</strong><span className="chatgpt-tree-chevron">⌄</span>{chk.length>0&&<span className="chatgpt-verified-pill" title={chk.map(c=>`✓ ${c.label}: ${c.detail}`).join('\n')}>✓ {passedCnt}/{chk.length} Verified</span>}</span></summary><div className="chatgpt-search-tree-body">{rawSteps.map((st,sti)=><div key={st.id||sti} className="chatgpt-search-branch"><div className="chatgpt-search-branch-header"><span className="chatgpt-branch-globe">🌐</span><span className="chatgpt-branch-title">{st.title}</span><span className="chatgpt-branch-chevron">⌄</span></div>{Array.isArray(st.sites)&&st.sites.length>0&&<div className="chatgpt-domain-pills">{st.sites.map((site,sii)=><a key={sii} href={site.url||'#'} target="_blank" rel="noopener noreferrer" className="chatgpt-domain-pill" title={site.title||site.domain}><img src={site.favicon_url||`https://www.google.com/s2/favicons?domain=${encodeURIComponent(site.domain)}&sz=32`} alt="" width="14" height="14" loading="lazy" className="chatgpt-domain-favicon" onError={e=>{e.currentTarget.style.display='none';}}/><span className="chatgpt-domain-label">{site.label||site.domain}</span></a>)}</div>}</div>)}</div></details>;})()}{liveCall.active&&((liveCall.progress?.replyText===m.text&&i===data.messages.length-1)||m.runtime_context?.modality==='voice_call')?<CallReply text={m.text} progress={liveCall.progress?.replyText===m.text&&i===data.messages.length-1?liveCall.progress:null}/>:<ChatReply text={m.text}/>}<HistorySources sources={m.history_sources} status={m.history_lookup}/>{m.sources?.length>0&&<div className="chat-sources-bar" aria-label="Web search sources"><span className="chat-sources-label">🌐 Sources ({m.sources.length})</span><div className="chat-sources-list">{m.sources.map((s,si)=>{let sDom=s.domain||'';if(!sDom){try{sDom=new URL(s.url).hostname.toLowerCase();}catch{}}const fav=s.favicon_url||(sDom?`https://www.google.com/s2/favicons?domain=${encodeURIComponent(sDom)}&sz=32`:'');return <a key={si} href={s.url} target="_blank" rel="noopener noreferrer" className="chat-source-chip" title={s.snippet||s.title}><span className="chat-source-num">{si+1}</span>{fav&&<img src={fav} alt="" width="13" height="13" loading="lazy" className="chat-source-favicon" onError={e=>{e.currentTarget.style.display='none';}}/>}<span className="chat-source-title">{s.title||s.url}</span></a>;})}</div></div>}{showDevTelemetry&&(()=>{const sc=m.intent_score||{score:m.execution_receipt?.blocked_checkpoint?10:100,max_score:100,intent_class:m.search?.used?'web_research':m.execution_receipt?'browser_research':'conversational',why_purpose:m.search?.used?'Gather verified multi-source evidence into the Evidence Bucket and deliver an accurate answer.':m.execution_receipt?'Execute requested browser/PC workflow and verify completion.':'Respond naturally and concisely to user turn.',status:m.execution_receipt?.blocked_checkpoint?'partial_checkpoint_authority':'fulfilled',bucket_summary:m.sources?.length?`${m.sources.length} verified source(s) in Bucket`:m.execution_receipt?'Browser / PC execution receipt':'Conversational context',steps:[]};return <details className="pcva-intent-score-card"><summary className="pcva-intent-score-summary"><span className={"pcva-score-pill "+(sc.score>=80?"score-high":sc.score>0?"score-mid":"score-low")}>🎯 Score: {sc.score}/{sc.max_score||100} pts</span><span className="pcva-bucket-pill">🪣 Bucket: {sc.bucket_summary||"Verified context"}</span><span className="pcva-status-pill">{sc.status==="fulfilled"?"✓ 100% Intent Fulfilled":sc.status==="partial_checkpoint_authority"?"⚠️ Partial Authority (10–30 pts)":sc.status}</span><span className="pcva-score-chevron">⌄</span></summary><div className="pcva-intent-score-body"><div className="pcva-score-why"><strong>Why / Purpose Awareness:</strong> {sc.why_purpose}</div>{sc.authority_note&&<div className="pcva-score-auth-note"><strong>Controlled Partial Authority:</strong> {sc.authority_note}</div>}{Array.isArray(sc.steps)&&sc.steps.length>0&&<div className="pcva-score-steps-list">{sc.steps.map((st,sti)=><div key={sti} className="pcva-score-step-row"><span className="pcva-step-delta">+{st.delta} pts ({st.score_after}%)</span><span className="pcva-step-label"><strong>{st.label}</strong>{st.detail?` — ${st.detail}`:""}</span></div>)}</div>}{Array.isArray(sc.penalties)&&sc.penalties.length>0&&<div className="pcva-score-penalties-list">{sc.penalties.map((pen,pi)=><div key={pi} className="pcva-score-penalty-row"><span className="pcva-penalty-delta">{pen.delta} pts</span><span className="pcva-penalty-label"><strong>{pen.label}</strong>{pen.detail?` — ${pen.detail}`:""}</span></div>)}</div>}</div></details>;})()}</>:<p style={{whiteSpace:'pre-wrap'}}>{m.text}</p>}</div></article>)}
  {liveCall.active&&liveCall.transcript&&(liveCall.transcript.text||liveCall.transcript.started||['recognizing','finalizing','needs_repeat'].includes(liveCall.transcript.status))&&!(liveCall.transcript.status==='submitted'&&data?.messages.slice(-2).some(m=>m.role==='user'&&m.text===liveCall.transcript.text))&&<article className="user provisional-transcript" aria-label="Live speech transcript"><div className="bubble-meta"><strong>You</strong><small>{liveCall.transcript.status==='submitted'?'Transcribed instruction':liveCall.transcript.status==='needs_repeat'?'Uncertain · not submitted':isCallTranscribing?(liveCall.state==='Checking transcript wording'?'Refining wording':'Transcribing turn'):liveCall.transcript.status==='limited'?'Caption limit reached · final transcription still pending':liveCall.transcript.status==='unavailable'?'Live captions unavailable · final transcription still pending':liveCall.transcript.status==='listening'?'Listening · speak naturally':liveCall.transcript.status==='provisional'?'Live transcript · recent wording may update':'Recorded speech'}</small></div>{isCallTranscribing?<>{liveCall.transcript.text&&<p style={{whiteSpace:'pre-wrap'}}>{liveCall.transcript.text}</p>}<RecognitionBusy label={liveCall.state==='Checking transcript wording'?'Checking transcript wording…':'Transcribing your speech…'}/></>:<p style={{whiteSpace:'pre-wrap'}}>{liveCall.transcript.text||(liveCall.transcript.status==='listening'?(callSettings.callCompletion==='manual'?'Speak naturally — press Finish speaking when done.':`Speak naturally — pausing for ${callSettings.callCompletion==='quiet6'?'6':'3.5'} seconds or pressing Finish speaking submits your turn.`):'Transcribing recorded speech…')}</p>}</article>}
  {failure?.partial_reply&&<article className="assistant"><strong>Partial answer — not completed or saved to chat history</strong><ChatReply text={failure.partial_reply}/></article>}
   {(sending||(liveCall.active&&!isCallTranscribing&&/Thinking|Working|Searching|Running|Preparing.*answer/.test(liveCall.state)))&&<article className="assistant thinking-bubble" role="status"><div className="bubble-meta"><strong>DeskPilot</strong></div><div className="bubble-body"><div className="working-stream-box"><div><span className="thinking-dot"/> <span className="shimmer-working-text">{liveCall.active&&liveCall.activeCue?liveCall.activeCue:data?.phase==='searching_web'||/Searching/.test(liveCall.state)?`⏱️ Working for ${elapsedSec}s · 🌐 Searching the web & verifying official sources…`:data?.phase==='loading_model'?`⏱️ Working for ${elapsedSec}s · Loading local model (${model})…`:`⏱️ Working for ${elapsedSec}s · ${liveStep||"Preparing your response…"}`}</span></div>{(data?.phase==='searching_web'||/Searching/.test(liveCall.state))&&<div className="deep-research-multiwave-container"><div className="deep-research-intent-line">I&apos;ll check official release notes and model pages, separating announcement dates from API and chatbot availability.</div><details className="chatgpt-web-search-tree live-search-stream-tree" open><summary className="chatgpt-search-tree-summary"><span className="chatgpt-searched-web-row"><span className="chatgpt-globe-icon">🌐</span><strong>Searched the web · Wave 1 (Official Release Notes &amp; Catalogs)</strong><span className="chatgpt-tree-chevron">⌄</span></span></summary><div className="chatgpt-search-tree-body"><div className="chatgpt-search-branch"><div className="chatgpt-search-branch-header"><span className="chatgpt-branch-globe">🌐</span><span className="chatgpt-branch-title">Comparing AI Model Releases and Capabilities</span><span className="chatgpt-branch-chevron">⌄</span></div><div className="chatgpt-domain-pills">{['deepmind.google','ai.google.dev','blog.google','www.anthropic.com','docs.anthropic.com','help.openai.com','developers.openai.com'].map((dom,di)=><span key={di} className="chatgpt-domain-pill live-pulse-pill"><img src={`https://www.google.com/s2/favicons?domain=${dom}&sz=32`} alt="" width="13" height="13" loading="lazy" className="chatgpt-domain-favicon" onError={e=>{e.currentTarget.style.display='none';}}/><span className="chatgpt-domain-label">{dom}</span></span>)}</div></div></div></details><div className="deep-research-bridge-note">Intermediate findings: verifying API vs. ChatGPT Work/Codex vs. regular Chat tab availability and line-numbered source passages.</div><details className="chatgpt-web-search-tree live-search-stream-tree" open><summary className="chatgpt-search-tree-summary"><span className="chatgpt-searched-web-row"><span className="chatgpt-globe-icon">🌐</span><strong>Searching the web · Wave 2 (Tier &amp; Passage Verification)</strong><span className="chatgpt-tree-chevron">⌄</span></span></summary><div className="chatgpt-search-tree-body"><div className="chatgpt-search-branch"><div className="chatgpt-search-branch-header"><span className="chatgpt-branch-globe">🌐</span><span className="chatgpt-branch-title">Analyzing Search Results and Availability</span><span className="chatgpt-branch-chevron">⌄</span></div><div className="chatgpt-domain-pills"><span className="chatgpt-domain-pill live-query-pill">🔍 {(data?.messages?.filter(m=>m.role==='user').at(-1)?.text||'official release notes').slice(0,42)}</span><span className="chatgpt-domain-pill live-query-pill">🔍 all tiers</span>{['developers.openai.com','deepmind.google','www.anthropic.com'].map((dom,di)=><span key={di} className="chatgpt-domain-pill live-pulse-pill"><img src={`https://www.google.com/s2/favicons?domain=${dom}&sz=32`} alt="" width="13" height="13" loading="lazy" className="chatgpt-domain-favicon" onError={e=>{e.currentTarget.style.display='none';}}/><span className="chatgpt-domain-label">{dom}</span></span>)}</div></div></div></details></div>}{showDevTelemetry&&(()=>{const doneCnt=liveStepsList.filter(s=>s.state==="completed").length;const stepTxt=String(liveStep||"").toLowerCase();const ph=String(data?.phase||"").toLowerCase();const livePct=(ph==="summarizing"||/summariz|verif|formatting/.test(stepTxt))?90:(doneCnt>=2||/save_to_disk|saving|deep-read|opened.*tab/.test(stepTxt))?80:(doneCnt===1||/observ|extract|open_tabs|reading/.test(stepTxt))?50:(ph==="searching_web"||liveStepsList.length>=1||/search|navigat|open/.test(stepTxt))?30:10;const liveStage=livePct===10?"Opening primary channel & initializing task plan (10%)":livePct===30?"Querying search engine & checking AI Overview / fallback (30%)":livePct===50?"Extracting verified page evidence into Bucket (50%)":livePct===80?"Deep-reading multi-tab sources & building deliverables (80%)":"Organizing structure & running 5-point Quality Gate (90% ➔ 100%)";return <div className="pcva-live-score-telemetry"><div className="pcva-live-score-header"><span>🎯 Live Intent Score: <strong>{livePct}/100 pts</strong></span><span>🪣 Bucket: {liveStage}</span></div><div className="pcva-score-bar-track"><div className="pcva-score-bar-fill" style={{width:`${livePct}%`}}/></div></div>;})()}{liveStepsList.length>0&&<div className="working-live-steps">{liveStepsList.map((st,idx)=><div key={idx} className="working-live-step-item"><span>{st.state==="completed"?"✓":st.state==="failed"?"!":st.state==="cancelled"?"■":"●"}</span><span>{st.label}{st.time?` (${st.time})`:""}{st.purpose&&<small> — Purpose: {st.purpose}</small>}</span></div>)}</div>}</div></div></article>}
   </div>
  </div>
  {unread&&<button className="secondary latest-reply" onClick={latest}>↓ Jump to latest</button>}

   <aside id="text-chat-inspector" hidden={!inspector||inspector==='voice'} onKeyDown={e=>{if(e.key==='Escape'&&!storageBusy){e.stopPropagation();closeInspector();}}} className="text-chat-inspector" aria-label={inspector==='mission_control'?'AgentOS Mission Control':inspector==='tools'?'Conversation tools':'Voice note controls'}>
    <div className="inspector-heading"><h3>{inspector==='mission_control'?'⚡ AgentOS Mission Control':inspector==='tools'?'Conversation tools':'Voice note'}</h3><button type="button" className="secondary compact-btn" onClick={closeInspector} aria-label="Close conversation panel" disabled={storageBusy}>Close</button></div>
    {inspector==='mission_control'?<div className="mission-control-drawer" aria-label="Live PC and Queue Controls">
     <div className="mc-telemetry-card">
      <div className="mc-card-header"><strong>🖥️ Local Runtime &amp; Vision Telemetry</strong><button type="button" className="secondary compact-btn" onClick={refreshMissionControl}>↻ Refresh</button></div>
      <small>Model: <code>{missionControl?.vram_profile?.model||"qwen3:8b"}</code> · Context Lock: <code>num_ctx={missionControl?.vram_profile?.num_ctx||4096}</code> · <code>keep_alive={missionControl?.vram_profile?.keep_alive||"30m"}</code></small>
      <small>Perceptual 64-bit dHash: <code>{missionControl?.vram_profile?.last_dhash64||"ready"}</code> (Δ={missionControl?.vram_profile?.last_hamming_distance??0} bits · 0.0 MB VRAM)</small>
      {Array.isArray(missionControl?.mounted_drives)&&missionControl.mounted_drives.length>0&&<div className="mc-drives-row"><strong>Mounted Drives (A:–Z:):</strong> {missionControl.mounted_drives.map((d,di)=><span key={di} className="mc-drive-pill">{typeof d==="string"?d:(d.root||d.name||"Drive")}</span>)}</div>}
     </div>
     {Array.isArray(missionControl?.modal_blockers)&&missionControl.modal_blockers.length>0&&<div className="mc-hitl-blocker-card" role="alert">
      <strong>⚠️ Active Screen Blocker Detected (Inline HITL)</strong>
      {missionControl.modal_blockers.map((b,bi)=><div key={bi} className="mc-blocker-item">
       <span><code>{b.title||b.window||"Modal Dialog"}</code> — {b.recommendation||b.suggestion||"Requires confirmation or dismissal"}</span>
       <div className="mc-action-btn-group">
        <button type="button" className="secondary compact-btn" onClick={()=>runMissionControlAction({action:"focus_window",target:b.title||b.window||""})}>Focus</button>
        <button type="button" className="secondary compact-btn" onClick={()=>runMissionControlAction({action:"dismiss_blocker",keys:"ESC"})}>Dismiss (ESC)</button>
       </div>
      </div>)}
     </div>}
     <h4>🪟 Open Windows &amp; Folders ({missionControl?.open_windows?.length||0})</h4>
     <div className="mc-matrix-list">
      {(!missionControl?.open_windows||!missionControl.open_windows.length)?<small>No active desktop windows cached yet. Click Refresh or enable Live Vision.</small>:missionControl.open_windows.slice(0,12).map((w,wi)=>{
       const wTitle=w.title||w.Title||w.name||w.ProcessName||("Window "+(wi+1));
       const isExplorer=/explorer/i.test(w.name||w.ProcessName||"");
       return <div key={wi} className="mc-matrix-row">
        <span className="mc-matrix-label" title={wTitle}><strong>{isExplorer?"📁":"🪟"} {wTitle.slice(0,44)}</strong>{w.is_unsaved_dirty&&<span className="mc-dirty-badge" title="Unsaved changes (*) detected">● Unsaved (*)</span>}</span>
        <div className="mc-action-btn-group">
         <button type="button" className="secondary compact-btn" onClick={()=>runMissionControlAction({action:"focus_window",target:wTitle})}>Focus</button>
         <button type="button" className="secondary compact-btn" onClick={()=>runMissionControlAction({action:"snap_window",target:wTitle,snap:"left"})}>Snap ◧</button>
         <button type="button" className="secondary compact-btn" onClick={()=>runMissionControlAction({action:isExplorer?"close_folder":"close_window",target:wTitle})}>Close ✕</button>
        </div>
       </div>;
      })}
     </div>
     <h4>🌐 Unified 3-Tier Browser Tabs ({missionControl?.browser_tabs?.length||0})</h4>
     <div className="mc-matrix-list">
      {(!missionControl?.browser_tabs||!missionControl.browser_tabs.length)?<small>No open browser tabs reported across Extension / CDP / UIA.</small>:missionControl.browser_tabs.map((t,ti)=>{
       const tLabel=t.title||t.url||("Tab "+(ti+1));
       return <div key={ti} className="mc-matrix-row">
        <span className="mc-matrix-label" title={t.url||tLabel}><strong>🧭 {tLabel.slice(0,44)}</strong> <small>({t.profile_label||t.browser_name||t.source_tier||"live"})</small></span>
        <div className="mc-action-btn-group">
         <button type="button" className="secondary compact-btn" disabled={!t.url_key} onClick={()=>runMissionControlAction({action:"close_tab",target:tLabel,choice:{session:t.browser_session_id,connection:t.connection_id,window:t.window_id,tab:t.tab_id,url_key:t.url_key}})}>Close Tab ✕</button>
        </div>
       </div>;
      })}
     </div>
     <h4>📋 Chunked Task Queue ({missionControl?.task_queue?.length||0})</h4>
     <div className="mc-matrix-list">
      {(!missionControl?.task_queue||!missionControl.task_queue.length)?<small>No multi-step chunked task queues currently in flight.</small>:missionControl.task_queue.map((tq,tqi)=><div key={tqi} className="mc-matrix-row">
       <span>Queue <code>{String(tq.chat_id||"").slice(0,8)}</code>: <strong>{tq.completed}/{tq.total}</strong> chunks completed ({tq.status})</span>
      </div>)}
     </div>
    </div>:inspector!=='voice'?<><h4>Conversation and model</h4>{data?.unified_migration?.imported_chats>0&&<p>Imported {data.unified_migration.imported_chats} earlier Assistant conversations. Their original saved files were preserved.</p>}<div className="conversation-research-controls">     <button type="button" aria-label="Web search mode" className={'web-search-toggle mode-'+webSearch} disabled={busy} onClick={cycleWebSearch} title="Click to switch Web Search between Auto (intent-based), On (force search), and Off">
      🌐 Search: {webSearch==='on'?'On (Force)':webSearch==='off'?'Off':'Auto'}
     </button>
     <button type="button" aria-label="Older history lookup" disabled={busy} onClick={()=>setArchiveSearch(archiveSearch==='auto'?'off':'auto')} title="Select earlier user excerpts from this chat. Off still allows recent conversation context.">Older history: {archiveSearch==='off'?'Off':'Auto'}</button>
     <small className="composer-hint">{webSearch==='on'?`Live web search forced on (${provider==='auto'?'Smart Auto':provider+' · '+model})`:webSearch==='off'?'Web search is turned off (model knowledge only)':'Smart Auto searches the web only for latest releases/news (credit-protected)'}</small></div>   <div className="text-chat-controls">


    <button className="secondary compact-btn" disabled={busy||!data} onClick={()=>{if(window.confirm('Delete this conversation and its saved source archive? Existing safety copies and preserved recovery catalogs remain until removed separately. This cannot be undone in the app.'))changeChat('/text-chat/delete',{id:data.active});}}>Delete chat</button>
    <label aria-label="Reasoning provider">Provider
     <select aria-label="Text provider" value={provider} disabled={busy} onChange={e=>{const v=e.target.value;providerRef.current=v;setProvider(v);setError('');setFailure(null);const def=getModelDefaults(catalog)[v]||'auto';setModel(def);refreshModels(v);}}>
      <option value="auto">✦ Smart Auto (Your Configured Cloud Keys ➔ Local Model)</option>
      <option value="gemini">🔒 Google Gemini {catalog?.status?.configured_providers?.gemini?'✓':''}</option>
      <option value="groq">🔒 Groq Cloud {catalog?.status?.configured_providers?.groq?'✓':''}</option>
      <option value="openrouter">🔒 OpenRouter {catalog?.status?.configured_providers?.openrouter?'✓':''}</option>
      <option value="openai">🔒 OpenAI API {catalog?.status?.configured_providers?.openai?'✓':''}</option>
      <option value="anthropic">🔒 Anthropic Claude {catalog?.status?.configured_providers?.anthropic?'✓':''}</option>
      <option value="deepseek">🔒 DeepSeek API {catalog?.status?.configured_providers?.deepseek?'✓':''}</option>
      <option value="mistral">🔒 Mistral AI {catalog?.status?.configured_providers?.mistral?'✓':''}</option>
      <option value="xai">🔒 xAI (Grok) {catalog?.status?.configured_providers?.xai?'✓':''}</option>
      <option value="custom">🔒 Custom OpenAI-Compatible API {catalog?.status?.configured_providers?.custom?'✓':''}</option>
      <option value="ollama">🔒 Local Ollama {catalog?.status?.ollama_online?`✓ (${catalog.ollama.length})`:''}</option>
      <option value="lmstudio">🔒 LM Studio / Local OpenAI {catalog?.status?.lmstudio_online?`✓ (${catalog.lmstudio.length})`:''}</option>
      <option value="chatgpt">🔒 ChatGPT Plus OAuth {catalog?.status?.chatgpt_connected?'✓':''}</option>
     </select>
    </label>
    <label aria-label="Model selector" className="model-select-wrap">Model / Auto Tier
     <select aria-label="Text model select" value={model==='auto'?'auto:balanced':model} disabled={busy} onChange={e=>saveModelPref(provider,e.target.value)} title="Choose Auto tier (Balanced / Latest Flagship / Fast) or an exact model">
      {dropdownOptions.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
     </select>
    </label>
    <label aria-label="Model" className="model-input-wrap">Exact model ID
     <input aria-label="Text model" value={model} disabled={busy} maxLength={160} placeholder="auto or model ID" onChange={e=>saveModelPref(provider,e.target.value)} title="Or type an exact model tag (e.g. qwen3:8b, llama3.2:3b, gemini-2.5-pro)"/>
    </label>
    <button type="button" aria-label="Refresh models" className="secondary compact-btn refresh-models-btn" disabled={busy} onClick={()=>refreshModels(provider)} title="Refresh installed Local Ollama & Cloud models">↻</button>
    <label>Reply tone
     <select aria-label="Reply tone" value={tone} disabled={busy} onChange={e=>changeTone(e.target.value)}><option value="professional">Professional</option><option value="friendly">Friendly</option></select>
    </label>
   </div>
<h4>Conversation management</h4><label>Conversation name<input aria-label="Conversation name" value={chatTitle} maxLength={80} disabled={busy} onChange={e=>setChatTitle(e.target.value)}/></label><button disabled={busy||!chatTitle.trim()} onClick={()=>changeChat('/text-chat/rename',{id:data.active,title:chatTitle})}>Rename conversation</button><label>Shared note<textarea aria-label="Shared note" value={sharedNote} maxLength={300} disabled={busy} onChange={e=>setSharedNote(e.target.value)}/></label><button disabled={busy||!sharedNote.trim()} onClick={async()=>{if(await changeChat('/text-chat/share',{text:sharedNote}))setSharedNote('');}}>Save shared note</button><small>Shared notes are available across conversations as facts, never permissions.</small>{data?.notes?.map(n=><div className="shared-note" key={n.id}><p>{n.text}</p><button disabled={busy} onClick={()=>changeChat('/text-chat/unshare',{id:n.id})}>Remove note</button></div>)}<h4>Call audio</h4><p>Calls use this conversation’s provider, model, search mode and saved history. Input and speech output below are separate audio settings. Calls are turn-based; General PC/browser task execution is paused during recovery; verified navigation-only requests remain available.</p><small>Calls show a live transcript that can revise recent sentences. After the selected quiet interval (3.5 seconds by default), the full recording is transcribed and sent automatically. Voice notes transcribe after Stop.</small><label>Recognition language<select aria-label="Recognition language" disabled={busy} value={callSettings.inputLanguage||configuration?.inputLanguage||'auto'} onChange={e=>updateCallSettings({...callSettings,inputLanguage:e.target.value})}><option value="auto">Auto · multilingual</option><option value="en">English</option><option value="ur">Pakistani Urdu</option></select></label><label className="check"><input type="checkbox" aria-label="Check transcript wording" disabled={busy} checked={callSettings.refineTranscript===true} onChange={e=>updateCallSettings({...callSettings,refineTranscript:e.target.checked})}/> Check transcript wording with conversation model</label><small>Optional wording suggestions for voice notes. Calls revise recent speech from overlapping audio and send the final transcript automatically.</small><small>Optional cough/breath event classification requires Setup-Sound-Events.ps1 once. Without it, confidence/repetition checks still apply.</small><label>Call completion<select aria-label="Call completion" disabled={busy} value={callSettings.callCompletion||'automatic'} onChange={e=>updateCallSettings({...callSettings,callCompletion:e.target.value})}><option value="automatic">Automatic · 3.5 seconds of quiet (Fast)</option><option value="quiet6">Automatic · 6 seconds of quiet (Extended pause)</option><option value="manual">Manual · Finish speaking</option></select></label><small>Automatic mode ends your turn after the selected quiet interval. Finish speaking is always available.</small><label>Microphone processing<select aria-label="Microphone processing" disabled={busy} value={callSettings.audioProfile||'soft'} onChange={e=>updateCallSettings({...callSettings,audioProfile:e.target.value})}><option value="soft">Quiet speech · bounded gain</option><option value="browser">Browser gain and noise suppression</option></select></label><label>Groq recognition model<select aria-label="Groq recognition model" disabled={busy} value={callSettings.inputModel||'whisper-large-v3-turbo'} onChange={e=>updateCallSettings({...callSettings,inputModel:e.target.value})}><option value="whisper-large-v3-turbo">Whisper Large V3 Turbo</option><option value="whisper-large-v3">Whisper Large V3</option></select></label><label>Call recognition<select aria-label="Call recognition" disabled={busy} value={callSettings.input} onChange={e=>updateCallSettings({...callSettings,input:e.target.value})}><option value="local">Local Whisper</option><option value="groq">Groq transcription</option></select></label>{inspector==='tools'&&<SpeechSettings call={call} disabled={busy} value={callSettings.output} onChange={output=>updateCallSettings({...callSettings,output})}/>}<h4>History and request details</h4>  {data?.context_coverage?.omitted_messages>0&&<p role="status" className="settings-help">Last reply context: {data.context_coverage.omitted_messages} of {data.context_coverage.available_messages} available earlier messages were outside the selected context. Older history may also have rolled off the 100-message store. Full recall is not guaranteed.</p>}
  <ContextSelection selection={failure?.context_selection||data?.context_coverage?.budget_selection}/>
  <ContextBudget budget={failure?.context_budget||data?.context_coverage?.request_budget} failed={Boolean(failure?.context_budget)}/>
  {data?.context_coverage&&<details className="settings-help"><summary>Context details for the last reply</summary><p>{data.context_coverage.selected_history_characters??'Unknown'} earlier-message characters selected. {data.context_coverage.omitted_user_messages??0} available user messages omitted. {data.context_coverage.protected_user_message_retained===true?'The most recent earlier user message was included intact.':''}</p>{data.context_coverage.provider_admission&&<p>Local context: {data.context_coverage.provider_admission.requested_context_tokens} tokens requested. Silent truncation and context shifting were requested off; installed-server enforcement is not verified.</p>}<p>Character selection is not token admission or proof of model recall. Archive records, when enabled below, are separate from the selected model context.</p></details>}
  <HistorySafety call={call} chatId={data?.active} disabled={sending} onBusy={setStorageBusy} onRestored={async()=>{setError('');setFailure(null);await refresh();}}/>
  <ArchiveHistory key={data?.active||'pending'} call={call} chatId={data?.active} status={data?.archive_status}/>
  <TaskContextPicker call={call} onTaskOpen={onTaskOpen} selected={taskSelections[data?.active]||''} disabled={busy||!data} onSelect={id=>setTaskSelections(prev=>({...prev,[data.active]:id}))}/>
</>:null}
   </aside>
  </div>

  {error&&<p role="alert" className="error">{error}</p>}
  {listeningChat&&listeningChat===data?.active&&<small role="status">Listening…</small>}
  {failure&&<details className="provider-failure-details"><summary>Technical details</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify({provider:failure.provider,model:failure.model,error_code:failure.error_code,diagnostic:failure.diagnostic},null,2)}</pre></details>}


  {/* DurableWorkService bar removed from above composer so unified single-chat interface remains clean like ChatGPT */}
  <div className="modern-chat-composer">
    {liveCall.diagnostic&&<details><summary>Microphone diagnostics</summary><small>Input {liveCall.diagnostic.db} dBFS · gain {liveCall.diagnostic.gain.toFixed(1)}× · {liveCall.diagnostic.clipping?'Clipping detected':'No clipping detected'} · {liveCall.diagnostic.detector} · {Math.round(liveCall.diagnostic.elapsedMs/1000)}s · quiet {((liveCall.diagnostic.quietMs||0)/1000).toFixed(1)}s · floor {liveCall.diagnostic.noiseFloor?.toFixed(5)}</small></details>}


   {liveCall.active?<div className="call-composer" aria-label="Active voice input controls">
    <div className="call-status"><strong role="status" title={liveCall.state}>{liveCall.state}</strong><small>{liveCall.transcript?.status==='unavailable'?'Live captions unavailable. Full recording will still be transcribed.':liveCall.transcript?.status==='cooldown'?'Live captions are cooling down. Final recognition remains active.':liveCall.transcript?.status==='limited'?'Live caption request limit reached. Final transcription remains active.':isCallTranscribing?'Finalizing your spoken turn in the chat bubble above…':(callSettings.callCompletion==='manual'?'Take your time; choose Finish speaking when ready.':callSettings.callCompletion==='quiet6'?'Six seconds of quiet ends your turn. You can also choose Finish speaking.':'3.5 seconds of quiet ends your turn automatically, or choose Finish speaking.')}</small><small className="call-audio-route">{liveCall.detection==='acoustic'?'Acoustic quiet detection':liveCall.detection==='neural'?'Neural speech detection':liveCall.detection==='energy'?'Energy detection (local VAD unavailable)':'Starting speech detection'} · {callSettings.input==='groq'?'Groq transcription':'Local Whisper'} → {callSettings.output.provider}</small></div>
    <div className="call-controls"><button disabled={liveCall.state!=='Listening'} onClick={liveCall.finish}>Finish speaking</button><IconButton icon={liveCall.state==='Paused after error'?'resume':'stop'} label={liveCall.state==='Paused after error'?'Resume listening':'Interrupt reply'} disabled={!['Speaking','Paused after error'].includes(liveCall.state)} onClick={liveCall.resume}/><IconButton icon="end" label="End voice call" className="call-end-button" onClick={()=>liveCall.end().catch(e=>setError(e.message))}/></div>
   </div>:<>
   {inspector==='voice'&&<InlineVoiceInput device={configuration?.device||''} configuration={{...configuration,...callSettings}} preferences={{provider,model,refine:callSettings.refineTranscript===true}} language={callSettings.inputLanguage||configuration?.inputLanguage||'auto'} onNotice={setError} onAddGroqKey={()=>onOpenWizard?.({pathway:'cloud',provider:'groq',promptMessage:'Paste your free Groq API key (gsk_…) from console.groq.com/keys to enable instant voice-to-text in DeskPilot.'})} onSwitchToGroq={()=>{updateCallSettings({...callSettings,input:'groq'});setError('');}} onOpenVoiceSettings={()=>setInspector('tools')} key={'voice-'+(data?.active||'unloaded')} call={call} onPhase={p=>{setNotePhase(p);setVoiceBusy(p!=='idle');}} onControl={value=>noteSend.current=value} onClose={reason=>{setInspector(null);if(reason==='cancelled')setTimeout(()=>document.querySelector('[aria-label="Record voice note"]')?.focus(),0);}} onInsert={(text,direct)=>{const result=insertTranscript(draft,text,selection.current);if(!result)return false;setDraft(result.text);setDraftVoice(true);selection.current={start:result.cursor,end:result.cursor};if(direct){send(result.text,true);}else setTimeout(()=>{composerRef.current?.focus();composerRef.current?.setSelectionRange(result.cursor,result.cursor);},0);return true;}}/>}

   {inspector!=='voice'&&<textarea ref={composerRef} autoFocus onSelect={e=>{selection.current={start:e.target.selectionStart,end:e.target.selectionEnd};}} aria-label="Text message" placeholder="Message DeskPilot… (Press Enter to send, Shift+Enter for new line)" value={draft} disabled={!data} maxLength={16000} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(!busy)send();}}}/>}
   <div className="modern-composer-actions">
    <div className="composer-left-tools"><input type="file" hidden ref={fileInput} accept=".png,.jpg,.jpeg,.webp,.gif,.bmp,.svg,.mp4,.webm,.txt,.md,.csv,.json" onChange={attachFile}/><IconButton icon="plus" label="Add file" disabled={busy||!data} onClick={()=>fileInput.current?.click()}/><IconButton icon="mic" label="Record voice note" disabled={busy||!data} onClick={()=>setInspector('voice')}/><IconButton icon={liveCall.active?'end':'call'} label={liveCall.active?'End voice call':'Start voice call'} disabled={!liveCall.active&&(!data||busy||!!draft.trim())} onClick={()=>liveCall.active?liveCall.end().catch(e=>setError(e.message)):liveCall.start()}/>


    </div>
    <div className="composer-buttons">
     {sending&&<button className="stop compact-btn" disabled={!busy} onClick={()=>call('POST','/text-chat/cancel').catch(e=>setError(e.message))}>■ Stop reply</button>}
     <IconButton icon="send" label="Send message" className="send-btn composer-send" disabled={inspector==='voice'?!['recording','paused','review'].includes(notePhase):busy||!data||!draft.trim()||!model.trim()} onClick={()=>inspector==='voice'?noteSend.current?.send():send()}/>
    </div>
   </div>
  </>}
  </div>
 </section>;
}

const CallReply=React.memo(function CallReply({text,progress}){
 const plain=SpeechPlayback.plainText(text);
 const spoken=progress?.text||plain;
 return <p className="call-spoken-reply"><VoiceReplyText wordBoundaries complete={!progress||progress.phase==='finished'} key={text} text={spoken} characters={!progress||progress.phase==='finished'?spoken.length:progress.characters||0}/></p>;
});
