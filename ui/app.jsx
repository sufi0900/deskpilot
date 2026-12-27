import TaskPlanEditor from './TaskPlanEditor.jsx';
import TaskReconciliation from './TaskReconciliation.jsx';
import TaskRecord from './TaskRecord.jsx';
import {version as appVersion} from '../package.json';
import TextConversation from './TextConversation.jsx';
import SettingsOverview from './SettingsOverview';
import SetupWizard from './SetupWizard.jsx';
import {UpdateModal,JustUpdatedModal} from './UpdateModal.jsx';
import {normalizeConfig,DEFAULT_CONFIG} from './voice-policy';
import ServiceConnectorsPanel from './ServiceConnectorsPanel.jsx';
import BrowserReliabilityPanel from './BrowserReliabilityPanel.jsx';
import DeliveryFeed from './DeliveryFeed.jsx';
import KnowledgePanel from './KnowledgePanel.jsx';
import WorkMemoryPanel from './WorkMemoryPanel.jsx';
import SQLPanel from './SQLPanel';
import BrowserPanel from './BrowserPanel';
import Awareness from './Awareness';
import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';

const call=(m,p,b)=>window.agent.call(m,p,b);

function App(){
 const [planEditing,setPlanEditing]=useState(false);
 const [health,setHealth]=useState(null);
 const [models,setModels]=useState([]);
 const [model,setModel]=useState('qwen3:8b');
 const [text,setText]=useState('');
 const [task,setTask]=useState(null);
 const [history,setHistory]=useState([]);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [recording,setRecording]=useState(false);
 const [transcribing,setTranscribing]=useState(false);
 const [speak,setSpeak]=useState(false);
 const [acquiring,setAcquiring]=useState(false);
 const [liveActive,setLiveActive]=useState(false);
 const [stopSignal,setStopSignal]=useState(0);

 const [configuration]=useState(()=>{try{return normalizeConfig(JSON.parse(localStorage.getItem('assistant-provider-settings')));}catch{return DEFAULT_CONFIG;}});
 const [panel,setPanel]=useState('Chat');
 const [workspaceSub,setWorkspaceSub]=useState('browser');
 const [memorySub,setMemorySub]=useState('memory');
 const [sidebarCollapsed,setSidebarCollapsed]=useState(()=>{try{return localStorage.getItem('pcva-sidebar-collapsed')==='true';}catch{return false;}});
 function toggleSidebar(){setSidebarCollapsed(prev=>{const next=!prev;try{localStorage.setItem('pcva-sidebar-collapsed',String(next));}catch{}return next;});}

 const [openToolsSignal,setOpenToolsSignal]=useState(0);
 const [wizardModal,setWizardModal]=useState(null);
 const [providersVersion,setProvidersVersion]=useState(0);
 const [hasProviderConnected,setHasProviderConnected]=useState(null);
 const [updateInfo,setUpdateInfo]=useState(null);
 const [showUpdateModal,setShowUpdateModal]=useState(false);
 const [justUpdated,setJustUpdated]=useState(null);
 const [showDevTelemetry,setShowDevTelemetry]=useState(()=>{try{return localStorage.getItem('deskpilot-dev-telemetry')==='true';}catch{return false;}});
 function toggleDevTelemetry(val){setShowDevTelemetry(Boolean(val));try{localStorage.setItem('deskpilot-dev-telemetry',String(Boolean(val)));}catch{}}

 async function checkForUpdates(openModalIfAvailable=false){
  try{
   const res=await call('POST','/updater/check');
   if(res){
    setUpdateInfo(res);
    if(res.justUpdated)setJustUpdated(res.justUpdated);
    if(openModalIfAvailable&&res.updateAvailable)setShowUpdateModal(true);
   }
   return res;
  }catch(e){setError(e.message);return null;}
 }

 async function startUpdateDownload(){
  setError('');
  setShowUpdateModal(true);
  let poll=setInterval(async()=>{
   try{
    const st=await call('GET','/updater/status');
    if(st)setUpdateInfo(st);
   }catch{}
  },350);
  try{
   const res=await call('POST','/updater/download');
   if(res){
    setUpdateInfo(res);
    if(res.status==='ready')setShowUpdateModal(true);
   }
  }catch(e){
   try{const st=await call('GET','/updater/status');if(st)setUpdateInfo(st);}catch{}
  }finally{
   clearInterval(poll);
  }
 }

 async function cancelUpdateDownload(){
  try{
   const st=await call('POST','/updater/cancel');
   if(st)setUpdateInfo(st);
  }catch{}
 }

 async function applyUpdateAndRestart(){
  setUpdateInfo(prev=>prev?{...prev,status:'installing',error:null,statusMessage:'Launching installer and closing DeskPilot…'}:prev);
  try{
   const res=await call('POST','/updater/apply');
   if(res)setUpdateInfo(res);
  }catch(e){
   const msg=String(e?.message||e||'Failed to start installer.');
   try{
    const st=await call('GET','/updater/status');
    setUpdateInfo(st?{...st,status:st.status==='installing'?'ready':st.status,error:st.error||msg}:{status:'error',error:msg});
   }catch{
    setUpdateInfo(prev=>prev?{...prev,status:'ready',error:msg}:prev);
   }
  }
 }

 async function dismissJustUpdated(){
  setJustUpdated(null);
  try{await call('POST','/updater/dismiss-updated');}catch{}
 }

 const [callSettings,setCallSettings]=useState(()=>{try{const v=JSON.parse(localStorage.getItem('pcva-unified-call-settings'));if(v&&['local','groq'].includes(v.input)&&['windows','piper','groq','gemini'].includes(v.output?.provider))return v;}catch{}return {input:configuration.input==='groq'?'groq':'local',output:configuration.output.provider!=='live'?configuration.output:{provider:'windows',language:'English',model:'',voice:''}};});
 function saveCallSettings(v){setCallSettings(v);localStorage.setItem('pcva-unified-call-settings',JSON.stringify(v));}
 const [snapshot,setSnapshot]=useState(null);
 const recorder=useRef(null),stream=useRef(null),timer=useRef(null),lastSpoken=useRef('');

 function openWizard(opts={}){
  setWizardModal({
   pathway:opts.pathway||'cloud',
   provider:opts.provider||null,
   promptMessage:opts.promptMessage||''
  });
 }

 async function checkProviderStatus(){
  try{
   const ps=await call('GET','/providers/status');
   if(ps)setHasProviderConnected(Boolean(ps.hasAnyConfigured));
  }catch{}
 }

 async function perform(fn){setError('');setBusy(true);try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function exportDiagnostics(){const report=await call('GET','/diagnostics');const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='DeskPilot-diagnostics.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

 async function refresh(){
  setHealth(await call('GET','/health'));
  setHistory(await call('GET','/tasks'));
  setTask((await call('GET','/task-state')).task);
  await checkProviderStatus();
  if(configuration.reasoning==='ollama'){try{setModels((await call('GET','/models')).models);}catch{}}
 }

 useEffect(()=>{perform(refresh);call('GET','/updater/status').then(st=>{if(st){setUpdateInfo(st);if(st.justUpdated)setJustUpdated(st.justUpdated);}}).catch(()=>{});const upTimer=setTimeout(()=>{checkForUpdates(false);},3500);return()=>{clearTimeout(upTimer);clearTimeout(timer.current);stream.current?.getTracks().forEach(t=>t.stop());};},[]);
 useEffect(()=>{if(providersVersion>0)checkProviderStatus();},[providersVersion]);
 useEffect(()=>{if(task?.status!=='running')return;let active=true;const id=setInterval(async()=>{try{const next=await call('GET','/tasks/'+task.id);if(active){setTask(next);if(next.status!=='running')setHistory(await call('GET','/tasks'));}}catch(e){if(active)setError(e.message);}},700);return()=>{active=false;clearInterval(id);};},[task?.id,task?.status]);
 useEffect(()=>{if(speak&&!liveActive&&task?.status==='completed'&&lastSpoken.current!==task.id){lastSpoken.current=task.id;const u=new SpeechSynthesisUtterance(task.result);u.lang='en-US';speechSynthesis.speak(u);}},[task,speak,liveActive]);

 async function talk(){
  if(recording){recorder.current?.stop();return;}
  if(acquiring)return;setAcquiring(true);setError('');try{
   stream.current=await navigator.mediaDevices.getUserMedia({audio:true});let chunks=[];const r=new MediaRecorder(stream.current);recorder.current=r;
   r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
   r.onstop=async()=>{clearTimeout(timer.current);stream.current?.getTracks().forEach(t=>t.stop());setRecording(false);setTranscribing(true);try{const b=new Blob(chunks);if(b.size>8*1024*1024)throw Error('Recording too large. Use a shorter command.');const result=await call('POST','/voice',Array.from(new Uint8Array(await b.arrayBuffer())));if(result.needs_repeat)throw Error(result.reason||'Please repeat your instruction.');setText(result.text);}catch(e){setError(e.message);}finally{setTranscribing(false);}};
   r.start();setRecording(true);timer.current=setTimeout(()=>{if(r.state==='recording')r.stop();},60000);
  }catch(e){stream.current?.getTracks().forEach(t=>t.stop());setError(e.message);}finally{setAcquiring(false);}
 }

 const running=task?.status==='running',disabled=busy||running||recording||transcribing||acquiring||liveActive;
 const PRIMARY_NAV=[
  {id:'Chat',label:'Chat',icon:'◈'},
  {id:'Tasks',label:'Tasks',icon:'✓'},
  {id:'Workspace',label:'Workspace',icon:'◎'},
  {id:'Memory',label:'Memory',icon:'◷'}
 ];

 return <main data-panel={panel} className={"workspace"+((panel==="Chat")?" chat-only":"")+(sidebarCollapsed?" sidebar-collapsed":"")}>
  {wizardModal&&<SetupWizard
   call={call}
   initialPathway={wizardModal.pathway}
   initialProvider={wizardModal.provider}
   promptMessage={wizardModal.promptMessage}
   onComplete={saved=>{
    setWizardModal(null);
    setProvidersVersion(v=>v+1);
    if(saved?.provider==='groq'&&!health?.voice_ready){
     saveCallSettings({...callSettings,input:'groq'});
    }
   }}
   onClose={()=>setWizardModal(null)}
  />}
  {showUpdateModal&&updateInfo&&<UpdateModal
   info={updateInfo}
   onDownload={startUpdateDownload}
   onCancelDownload={cancelUpdateDownload}
   onApplyRestart={applyUpdateAndRestart}
   onClose={()=>setShowUpdateModal(false)}
  />}
  {justUpdated&&<JustUpdatedModal justUpdated={justUpdated} onDismiss={dismissJustUpdated}/>}

  <nav className="app-navigation" aria-label="Main navigation">
   <div className="brand-mark">
    <span className="brand-logo-badge" aria-hidden="true">D</span>
    <span>DeskPilot</span>
    <span className="sidebar-collapse-chip" role="button" tabIndex={0} aria-label="Collapse sidebar" title="Hide left navigation sidebar" onClick={toggleSidebar} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();toggleSidebar();}}}>«</span>
   </div>

   <div className="nav-primary-group">
    {PRIMARY_NAV.map(item=><button key={item.id} aria-current={panel===item.id?"page":undefined} className={panel===item.id?"selected":"secondary"} onClick={()=>setPanel(item.id)}>
     <span className="nav-symbol" aria-hidden="true">{item.icon}</span>{item.label}
    </button>)}
   </div>

   <div className="nav-bottom-group">
    {updateInfo?.updateAvailable&&<button type="button" className="nav-update-pill" onClick={()=>setShowUpdateModal(true)} title={`View DeskPilot v${updateInfo.latestVersion} update details & install`}>
     <span>{updateInfo.status==='downloading'?`⬇ Downloading ${updateInfo.percent||0}%`:updateInfo.status==='verifying'?'✓ Verifying SHA-256…':updateInfo.status==='ready'?`↻ Restart to Install v${updateInfo.latestVersion}`:updateInfo.status==='paused'?`↻ Resume Update (${updateInfo.percent||0}%)`:updateInfo.status==='installing'?'↻ Installing…':`⬆ Update to v${updateInfo.latestVersion}`}</span>
    </button>}
    <button aria-current={panel==="Settings"?"page":undefined} className={"nav-settings-btn "+(panel==="Settings"?"selected":"secondary")} onClick={()=>setPanel("Settings")}>
     <span className="nav-symbol" aria-hidden="true">🔑</span>
     <span className="nav-settings-label">Models &amp; Settings</span>
     {hasProviderConnected!==null&&<span className={"nav-status-dot "+(hasProviderConnected?"is-online":"is-needed")} title={hasProviderConnected?"AI provider connected":"Add an API key or local model"}/>}
    </button>
    <small className="nav-version-foot">DeskPilot v{appVersion} · Local-first</small>
   </div>
  </nav>

  <div className="app-body">
   <header>
    <div style={{display:"flex",alignItems:"center",gap:"12px"}}>
     {sidebarCollapsed&&<button type="button" className="secondary compact-btn sidebar-expand-btn" aria-label="Expand sidebar" title="Show left navigation sidebar" onClick={toggleSidebar}>☰</button>}
     <div>
      <span className="badge">DESKPILOT · v{appVersion}</span>
      <h1>{panel==="Settings"?"Models & Settings":panel}</h1>
     </div>
    </div>
    <button className="stop" onClick={()=>perform(async()=>{setStopSignal(x=>x+1);await call('POST','/stop');if(task)setTask(await call('GET','/tasks/'+task.id));speechSynthesis.cancel();})}>■ Stop active task</button>
   </header>

   <div hidden={panel!=="Settings"}>
    <SettingsOverview
     call={call}
     configuration={{...configuration,...callSettings,reasoning:"Selected per conversation"}}
     health={health}
     disabled={liveActive||busy||running}
     providersVersion={providersVersion}
     updateInfo={updateInfo}
     onCheckUpdates={()=>checkForUpdates(true)}
     onOpenUpdateModal={()=>setShowUpdateModal(true)}
     onInstallUpdate={startUpdateDownload}
     showDevTelemetry={showDevTelemetry}
     onToggleDevTelemetry={toggleDevTelemetry}
     onExportDiagnostics={()=>perform(exportDiagnostics)}
     onOpenWizard={openWizard}
     onProvidersChanged={()=>setProvidersVersion(v=>v+1)}
     onConfigure={()=>{setPanel("Chat");setOpenToolsSignal(n=>n+1);}}
     onReconnect={()=>perform(refresh)}
    >
     <DeliveryFeed call={call} ready={!!health}/>
    </SettingsOverview>
   </div>

   {error&&<div role="alert" className="error">{error}</div>}

   <div hidden={panel==="Settings"} className="chat-workspace">
    <div hidden={panel!=="Chat"} className="assistant-view">
     <TextConversation
      sidebarCollapsed={sidebarCollapsed}
      onToggleSidebar={toggleSidebar}
      callSettings={callSettings}
      onCallSettings={saveCallSettings}
      openToolsSignal={openToolsSignal}
      providersVersion={providersVersion}
      showDevTelemetry={showDevTelemetry}
      onOpenWizard={openWizard}
      onOpenSettings={()=>setPanel("Settings")}
      configuration={configuration}
      ready={!!health&&!busy&&!running&&!recording&&!transcribing}
      onActive={setLiveActive}
      stopSignal={stopSignal}
      call={call}
      onTaskOpen={next=>{setTask(next);setPanel('Tasks');}}
     />
    </div>

    <div hidden={panel!=="Workspace"} className="hub-subview">
     <nav className="subview-tabs" aria-label="Workspace sections">
      <button type="button" className={workspaceSub==='browser'?'selected':'secondary'} onClick={()=>setWorkspaceSub('browser')}>🌐 Browser &amp; Connectors</button>
      <button type="button" className={workspaceSub==='files'?'selected':'secondary'} onClick={()=>setWorkspaceSub('files')}>📁 Files &amp; Screen</button>
     </nav>
     <div hidden={workspaceSub!=='browser'} className="columns side-panel">
      <div className="tool-drawer">
       <ServiceConnectorsPanel call={call} ready={!!health}/>
       <BrowserReliabilityPanel call={call} ready={!!health}/>
       <BrowserPanel call={call} ready={!!health} busy={busy||running}/>
      </div>
      <div className="tool-drawer">
       <SQLPanel call={call} ready={!!health}/>
      </div>
     </div>
     <div hidden={workspaceSub!=='files'} className="columns side-panel">
      <div className="tool-drawer">
       <Awareness call={call} ready={!!health}/>
      </div>
      <div className="tool-drawer">
       <section>
        <h2>Screen Preview</h2>
        <p>Capture a read-only screenshot of your desktop or save it into your local workspace.</p>
        <div className="row">
         <button disabled={!health||busy} onClick={()=>perform(async()=>setSnapshot(await call('GET','/desktop-snapshot')))}>Capture screen preview</button>
         <button className="secondary" disabled={!health||busy} onClick={()=>perform(async()=>{const saved=await call('POST','/artifacts/capture');setSnapshot({...snapshot,artifact:saved.artifact});})}>Capture &amp; save PNG</button>
        </div>
        {snapshot?.artifact&&<article>
         <strong>Saved screenshot</strong>
         <pre>{JSON.stringify(snapshot.artifact,null,2)}</pre>
         <div className="row">
          <button disabled={busy} onClick={()=>perform(()=>call('POST','/artifacts/'+snapshot.artifact.artifact_id+'/open'))}>Open screenshot</button>
          <button className="secondary" disabled={busy} onClick={()=>perform(()=>call('POST','/artifacts/'+snapshot.artifact.artifact_id+'/reveal'))}>Show in Explorer</button>
         </div>
        </article>}
        {snapshot?.screens?.map((s,i)=><figure key={i}><img style={{maxWidth:'100%'}} src={s.image} alt={s.name}/><figcaption>{s.name}</figcaption></figure>)}
       </section>
      </div>
     </div>
    </div>

    <div hidden={panel!=="Memory"} className="hub-subview">
     <nav className="subview-tabs" aria-label="Memory sections">
      <button type="button" className={memorySub==='memory'?'selected':'secondary'} onClick={()=>setMemorySub('memory')}>🧠 Work Memory</button>
      <button type="button" className={memorySub==='knowledge'?'selected':'secondary'} onClick={()=>setMemorySub('knowledge')}>◇ Knowledge &amp; Skills</button>
     </nav>
     <div hidden={memorySub!=='memory'}><WorkMemoryPanel call={call} ready={!!health}/></div>
     <div hidden={memorySub!=='knowledge'}><KnowledgePanel call={call} ready={!!health}/></div>
    </div>

    <div hidden={panel!=="Tasks"} className="columns side-panel">
     <div className="tool-drawer">
      <section>
       <h2>Run a Structured Task</h2>
       <label>Local Ollama model
        <select value={model} disabled={disabled} onChange={e=>setModel(e.target.value)}>{[...new Set([model,...models])].map(m=><option key={m}>{m}</option>)}</select>
       </label>
       <label>Your instruction
        <textarea value={text} disabled={busy||running||recording||transcribing||acquiring} onChange={e=>setText(e.target.value)} maxLength={6000} placeholder="Create a folder named Projects, write Projects/notes.txt, then read it back."/>
       </label>
       <div className="row">
        <button disabled={disabled||!text.trim()} onClick={()=>perform(async()=>setTask(await call('POST','/plan',{text,model})))}>{busy?'Working…':'Prepare plan'}</button>
        <button className="secondary" disabled={busy||running||transcribing||acquiring||liveActive||!health?.voice_ready} onClick={talk}>{recording?'Stop & transcribe':transcribing?'Transcribing…':'● Talk'}</button>
       </div>
       <label className="check"><input type="checkbox" checked={speak} onChange={e=>setSpeak(e.target.checked)}/> Speak completion message</label>
      </section>
      <section>
       <h2>Recent tasks</h2>
       {!history.length&&<p>No tasks recorded yet.</p>}
       {history.map(t=><button className="history" key={t.id} disabled={disabled} onClick={()=>perform(async()=>{await call('POST','/tasks/'+t.id+'/focus');setTask(await call('GET','/tasks/'+t.id));})}><strong>{t.plan.summary}</strong><span>{t.status}</span></button>)}
      </section>
     </div>

     <section className="task">
      <h2>{task?'Task activity':'No active task'}</h2>
      {task?<>
       <span className="badge">{task.status.toUpperCase()}</span>
       <p>{task.plan.summary}</p>
       <code>Task ID: {task.id}</code>
       <TaskRecord record={task.task_record}/>
       <TaskPlanEditor key={task.id+':'+task.task_record?.revision_id} task={task} call={call} disabled={busy||running||recording||transcribing||acquiring} onEditing={setPlanEditing} onTask={next=>setTask(current=>current?.id===next.id?next:current)}/>
       <TaskReconciliation key={task.id} task={task} call={call} onTask={next=>setTask(current=>current?.id===next.id?next:current)}/>
       <ol>{task.plan.steps.map((s,i)=><li key={i}><strong>{s.tool}</strong><code>{s.target}</code>{s.text&&<pre>{s.text}</pre>}</li>)}</ol>
       {task.status==='review'&&<><p>Approve this exact plan to run it. Existing files are never overwritten.</p><button disabled={busy||running||recording||transcribing||acquiring||planEditing} onClick={()=>perform(async()=>setTask(await call('POST','/tasks/'+task.id+'/approve',{revision_id:task.task_record?.revision_id})))}>Approve &amp; run</button></>}
       {task.error&&<p className="error">{task.error}</p>}
       {task.result&&<p>{task.result}</p>}
       {(task.log||[]).map((l,i)=><article key={i}><strong>{i+1}. {l.tool} · {l.status}</strong>{l.output&&<pre>{JSON.stringify(l.output,null,2)}</pre>}</article>)}
      </>:<p>Prepare a structured PC or workspace task on the left, or chat directly in the Chat tab.</p>}
     </section>
    </div>
   </div>
  </div>
 </main>;
}

createRoot(document.getElementById('root')).render(<App/>);
