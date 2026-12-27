import React,{useState,useEffect} from 'react';
import TaskPlanEditor from './TaskPlanEditor.jsx';
import TaskReconciliation from './TaskReconciliation.jsx';
import TaskRecord from './TaskRecord.jsx';
import {detectTaskProposalIntent,summarizeDurableTask,proposeDurableTask,approveDurableTask,stopDurableTask} from '../desktop/conversation-core/durable-work.cjs';

export default function DurableWorkService({call,chatId=null,selectedTaskId='',onSelectTask,onTaskOpen,draftText='',model='auto',disabled=false}){
 const [task,setTask]=useState(null),[goalInput,setGoalInput]=useState(''),[busy,setBusy]=useState(false),[planEditing,setPlanEditing]=useState(false),[error,setError]=useState(''),[open,setOpen]=useState(false),[toolResult,setToolResult]=useState(null);

 useEffect(()=>{
  if(!selectedTaskId||!/^[a-f0-9]{24}$/.test(selectedTaskId)){setTask(null);return;}
  let active=true;
  call('GET','/tasks/'+selectedTaskId).then(t=>{if(active&&t?.id===selectedTaskId){setTask(t);setOpen(true);}}).catch(()=>{});
  return()=>{active=false;};
 },[selectedTaskId,call]);

 useEffect(()=>{
  if(task?.status!=='running')return;
  let active=true;
  const timer=setInterval(async()=>{
   try{
    const next=await call('GET','/tasks/'+task.id);
    if(active&&next?.id===task.id)setTask(next);
   }catch(e){
    if(active)setError(e.message);
   }
  },700);
  return()=>{active=false;clearInterval(timer);};
 },[task?.id,task?.status,call]);

 async function handlePropose(customGoal){
  const text=String(customGoal??(goalInput.trim()||draftText.trim())).trim();
  if(!text){setError('Type a task instruction or use one of the verified workflow buttons.');return;}
  setBusy(true);setError('');
  try{
   const created=await proposeDurableTask({call,text,model,chatId,modality:'text'});
   setTask(created);setGoalInput('');setOpen(true);
   onSelectTask?.(created.id);
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }

 async function handleDemo(kind){
  setBusy(true);setError('');
  try{
   const created=await call('POST','/demo/'+kind);
   setTask(created);setOpen(true);
   onSelectTask?.(created.id);
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }

 async function handleApprove(){
  if(!task?.id||!task?.task_record?.revision_id)return;
  setBusy(true);setError('');
  try{
   const started=await approveDurableTask({call,taskId:task.id,revisionId:task.task_record.revision_id});
   setTask(started);
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }

 async function handleStop(){
  if(!task?.id)return;
  setBusy(true);setError('');
  try{
   const res=await stopDurableTask({call,taskId:task.id});
   if(res.task)setTask(res.task);
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }

 async function handleResumeHandoff(){
  if(!task?.id)return;
  setBusy(true);setError('');
  try{
   const resumed=await call('POST',`/tasks/${task.id}/resume-handoff`);
   setTask(resumed);
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }

 async function handleReconcileWrite(){
  if(!task?.id)return;
  setBusy(true);setError('');
  try{
   const res=await call('POST',`/tasks/${task.id}/reconcile-write`,{step_index:0,observed_state:'verified'});
   if(res?.task)setTask(res.task);
   setToolResult({title:'U7.4 External Write Reconciliation',data:res});
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }

 async function runQuickAction(title,fn){
  setBusy(true);setError('');
  try{
   const data=await fn();
   setToolResult({title,data});
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }

 const summary=summarizeDurableTask(task);
 const running=task?.status==='running';
 const intent=detectTaskProposalIntent(draftText);

 return <section className="durable-work-service" aria-label="Shared durable work service">
  <div className="durable-work-bar">
   <button type="button" className="secondary compact-btn durable-toggle-btn" aria-expanded={open} onClick={()=>setOpen(!open)}>
    ✓ Durable tasks, pipelines &amp; multi-agent agency (CP5i–U13){summary?` · ${summary.headline}`:''}
   </button>
   {intent?.isTaskProposal&&<span className="durable-intent-banner" role="status">⚡ Action intent detected <button type="button" className="send-btn compact-btn" disabled={disabled||busy||running} onClick={()=>handlePropose(draftText)}>Propose &amp; review plan</button></span>}
   {draftText?.trim()&&!intent?.isTaskProposal&&<button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>handlePropose(draftText)}>＋ Prepare task from draft</button>}
   {task&&typeof onTaskOpen==='function'&&<button type="button" className="secondary compact-btn" disabled={busy} onClick={()=>onTaskOpen(task)}>Open in Tasks</button>}
   {summary?.is_verified_closed&&!open&&<span className="verified-closed-badge" role="status">✓ Verified ({summary.verified_steps}/{summary.total_steps})</span>}
  </div>
  {open&&<div className="durable-work-card">
   <div className="durable-work-propose">
    <div className="durable-work-propose-row">
     <input aria-label="Durable task goal" value={goalInput} disabled={disabled||busy||running} maxLength={6000} placeholder="Enter task goal, research topic, folder path, or Gmail draft instruction…" onChange={e=>setGoalInput(e.target.value)}/>
     <button type="button" className="send-btn compact-btn" disabled={disabled||busy||running||!goalInput.trim()} onClick={()=>handlePropose(goalInput)}>{busy?'Working…':'Prepare task plan'}</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>handleDemo('sandbox')}>Verified sandbox (CP5i)</button>
    </div>
    <div className="durable-work-phase-grid" role="group" aria-label="U4 to U9 workflow actions">
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U4.1–U4.4 Live Public Research & Saved Report',()=>call('POST','/research/run',{topic:goalInput.trim()||'Frontier AI Models 2026'}))}>🌐 Live research &amp; save report (U4)</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U4.2 Dedicated Agent Browser & Route Comparison',async()=>({browser_status:await call('GET','/research/browser-status'),route_comparison:await call('GET','/research/route-comparison')}))}>◎ Browser route comparison (U4.2)</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U5.1–U5.2 Scoped Folders & Dry-Run Organize Preview',async()=>({scoped_folders:await call('GET','/folders'),organize_preview:await call('POST','/files/organize-preview',{folder:goalInput.trim()||'Workspace'})}))}>▣ Organize preview &amp; folders (U5)</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U5.2 SHA-256 Content Duplicate Scan',()=>call('POST','/files/duplicates',{folder:goalInput.trim()||'Workspace'}))}>▣ Scan SHA-256 duplicates (U5.2)</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U5.4 Layout-Bound Visual Guidance Overlay',()=>call('POST','/guidance/annotate',{mode:'guide',shape:'rectangle',label:goalInput.trim()||'Target Control',text:'Layout-bound guidance annotation; auto-invalidates on layout change.',layout_revision:1}))}>▣ Visual guidance overlay (U5.4)</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U6.1–U6.4 Project Packs, TF-IDF Search & Skills',async()=>{const pack=await call('POST','/knowledge/packs',{project:'Cedarlab',title:goalInput.trim()||'Deployment SOP',text:'Scoped project knowledge pack verified under U6 with TF-IDF search.',version:1});const search=await call('POST','/knowledge/packs/search',{query:goalInput.trim()||'Deployment SOP',project:'Cedarlab',limit:4});const skills=await call('GET','/skills');return {saved_pack:pack,tfidf_search:search,skills_count:skills.skills?.length||0,candidates:skills.candidates?.length||0};})}>◇ Project pack &amp; TF-IDF search (U6)</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U7.1 & U7.3 Account-Bound Staged Draft (No Auto-Send)',()=>call('POST','/workflows/stage-draft',{service:'gmail',account:'owner@example.com',observed_account:'owner@example.com',to:'team@example.com',subject:goalInput.trim()||'Q1 Roadmap Review',body:'Staged authenticated draft verified under U7. Send remains blocked.'}))}>✉ Stage account-bound draft (U7)</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U8.1–U8.4 Persistent Schedules & CP6 6-Scenario Soak',async()=>{const sched=await call('POST','/supervisor/schedules',{name:goalInput.trim()||'Daily Workspace Audit',instruction:'Scan Workspace for duplicate files',cadence:'daily',enabled:true});const schedules=await call('GET','/supervisor/schedules');const status=await call('GET','/supervisor/status');const soak=await call('POST','/supervisor/soak-run');return {created_schedule:sched,total_schedules:schedules.schedules?.length||0,supervisor_status:status,cp6_soak_report:soak};})}>◷ Stored schedules &amp; fixture checks</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U9.1–U9.4 11-Gate Grand Qualification & Redacted Support Bundle',async()=>{const qualify=await call('POST','/release/qualify');const bundle=await call('POST','/release/support-bundle',{sample_secret:'sk-1234567890abcdefghijklmnop'});return {grand_qualification:qualify,redacted_support_bundle:bundle};})}>🚀 Release blockers &amp; support export</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U10.1–U10.3 Multi-Stage Pipeline & Progress Wait Sense (10%->50%->80%->100%)',()=>call('POST','/pipelines/run',{instruction:goalInput.trim()||'Generate 10 website images in ChatGPT, download to CampaignAssets, and upload to Pinterest with descriptions',target_folder:'CampaignAssets',item_count:10,platform:'Pinterest'}))}>⏳ Multi-stage pipeline &amp; wait sense (U10)</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U11.1–U11.4 Provision Pinterest & Facebook Multi-Agent Digital Agency Graph',()=>call('POST','/agency/provision-blueprint'))}>🕸️ Provision multi-agent agency graph (U11)</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U12.1–U12.3 Main Executive Assistant -> Group Head (Boss) -> Worker Division',()=>call('POST','/agency/main-assistant/dispatch',{instruction:goalInput.trim()||'Pinterest wale ko bolo ke aaj aapne ye 3 mazeed pins upload karni hain'}))}>👑 Main Assistant ➔ Boss ➔ Workers (U12)</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U13.1–U13.4 Frontier Interleaved Action Stream & Mid-Turn Channel Recovery',()=>call('POST','/rethink/run',{instruction:goalInput.trim()||'Copy video to Workspace, check connected Buffer channels (Facebook, Instagram, Pinterest), upload video, and recover newly connected channels mid-turn',chat_id:String(chatId||'chat-main'),user_connects_missing_mid_turn:true,simulate_transient_error_recovery:true}))}>🧠 Frontier rethink &amp; channel recovery stream (U13)</button>
     <button type="button" className="secondary compact-btn" disabled={disabled||busy||running} onClick={()=>runQuickAction('U13.3 Dedicated Per-Chat Browser Profile + Unified PC Access',()=>call('POST','/browser/profiles/bind',{chat_id:String(chatId||'chat-main')}))}>🌐 Bind chat browser profile (U13.3)</button>
    </div>
   </div>
   {error&&<p role="alert" className="error">{error}</p>}
   {toolResult&&<div className="durable-tool-result" role="region" aria-label={toolResult.title}>
    <div className="durable-tool-result-header"><strong>{toolResult.title}</strong><button type="button" className="secondary compact-btn" onClick={()=>setToolResult(null)}>Dismiss</button></div>
    {Array.isArray(toolResult.data?.blocks)?<div className="frontier-stream-layout">
     <div className="frontier-stream-main">
      <div className="frontier-elapsed-header"><span>{toolResult.data.elapsed_label||'Worked for 3m 12s'} ▸</span><code>{toolResult.data.browser_profile||'AgentControlProfile'}</code><span className="badge">Unified PC Access</span></div>
      {toolResult.data.blocks.map((b,bi)=>b.type==='narrative'?<div key={bi} className="frontier-narrative-block"><p className="frontier-narrative-en">{b.text_en}</p>{b.text_ur&&<p className="frontier-narrative-ur">{b.text_ur}</p>}</div>:<details key={bi} open className="frontier-action-group"><summary><span className="frontier-ag-icon">🌐</span> <span>{b.summary}</span> <span className="frontier-ag-caret">⌄</span></summary><ul className="frontier-ag-timeline">{(b.steps||[]).map((st,si)=><li key={si}><span className="frontier-step-icon">{st.icon==='file'?'📖':st.icon==='rethink'?'↻':st.icon==='check'?'✓':'🌐'}</span><div><strong>{st.label}</strong>{st.detail&&<small>{st.detail}</small>}</div></li>)}</ul></details>)}
     </div>
     {toolResult.data.inspector_drawer&&<aside className="frontier-stream-drawer" aria-label="Task outputs and sources">
      <div className="frontier-drawer-section"><h4>Scheduled</h4>{(toolResult.data.inspector_drawer.scheduled||[]).map((sc,i)=><div key={i} className="frontier-drawer-item"><strong>{sc.name}</strong><small>{sc.cadence} · {sc.status||'Active'}</small></div>)}</div>
      <div className="frontier-drawer-section"><h4>Outputs</h4>{(toolResult.data.inspector_drawer.outputs||[]).map((o,i)=><div key={i} className="frontier-drawer-item"><strong>{o.name}</strong><small>{o.kind}</small></div>)}</div>
      <div className="frontier-drawer-section"><h4>Sources</h4><div className="frontier-drawer-tags">{(toolResult.data.inspector_drawer.sources||[]).map((src,i)=><span key={i} className="badge">{src}</span>)}</div></div>
     </aside>}
    </div>:<pre>{JSON.stringify(toolResult.data,null,2)}</pre>}
   </div>}
   {task&&summary&&<div className="durable-task-active" aria-label="Active durable task">
    <div className="durable-task-header">
     <span className="badge">{task.status.toUpperCase()}</span>
     <strong>{summary.summary}</strong>
     <code>{summary.revision_id}</code>
     <span>{summary.headline}</span>
    </div>
    <TaskRecord record={task.task_record}/>
    <TaskPlanEditor key={task.id+':'+task.task_record?.revision_id} task={task} call={call} disabled={busy||running} onEditing={setPlanEditing} onTask={next=>setTask(next)}/>
    <TaskReconciliation key={task.id} task={task} call={call} onTask={next=>setTask(next)}/>
    <ol className="durable-task-steps">{(task.plan?.steps||[]).map((s,i)=><li key={i}><strong>{s.tool}</strong> <code>{s.target||''}</code>{s.text&&<pre>{s.text}</pre>}</li>)}</ol>
    <div className="durable-task-actions">
     {task.status==='review'&&<button type="button" className="send-btn compact-btn" disabled={busy||running||planEditing} onClick={handleApprove}>Approve &amp; run</button>}
     {task.status==='running'&&<button type="button" className="stop compact-btn" disabled={busy} onClick={handleStop}>■ Stop task</button>}
     {['waiting','waiting_for_user','interrupted'].includes(task.status)&&<button type="button" className="secondary compact-btn" disabled={busy} onClick={handleResumeHandoff}>↻ Resume after CAPTCHA/2FA (U7.2)</button>}
     {(task.status==='dispatched'||task.task_record?.reconciliation_required)&&<button type="button" className="secondary compact-btn" disabled={busy} onClick={handleReconcileWrite}>✓ Reconcile external write (U7.4)</button>}
     {summary.is_verified_closed&&<span className="verified-closed-badge" role="status">✓ Task verified &amp; closed ({summary.verified_steps}/{summary.total_steps} steps verified)</span>}
    </div>
    {task.error&&<p role="alert" className="error">{task.error}</p>}
    {task.result&&<p role="status">{task.result}</p>}
   </div>}
  </div>}
 </section>;
}
