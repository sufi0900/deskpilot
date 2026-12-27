import React from 'react';

function formatMB(bytes=0){
 const n=Number(bytes)||0;
 if(n<=0)return '';
 return (n/(1024*1024)).toFixed(1)+' MB';
}

function renderInline(text=''){
 const out=[];
 const parts=String(text||'').split(/(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)]+)/g);
 parts.forEach((p,i)=>{
  if(!p)return;
  if(p.startsWith('**')&&p.endsWith('**'))out.push(<strong key={i}>{p.slice(2,-2)}</strong>);
  else if(p.startsWith('`')&&p.endsWith('`'))out.push(<code key={i} className="update-inline-code">{p.slice(1,-1)}</code>);
  else if(/^https?:\/\//i.test(p)){
   const label=p.includes('/compare/')?'Compare changes on GitHub ↗':p.replace(/^https?:\/\//i,'').slice(0,48);
   out.push(<a key={i} className="setup-inline-link" href={p} target="_blank" rel="noopener noreferrer">{label}</a>);
  }else{
   out.push(p);
  }
 });
 return out;
}

function ReleaseNotesView({notes=''}){
 const lines=String(notes||'').split(/\r?\n/);
 const blocks=[];
 let bullets=[];
 const flushBullets=(key)=>{
  if(!bullets.length)return;
  blocks.push(<ul key={'ul-'+key} className="update-notes-list">{bullets.map((b,bi)=><li key={bi}>{renderInline(b)}</li>)}</ul>);
  bullets=[];
 };
 lines.forEach((raw,idx)=>{
  const line=raw.trim();
  if(!line){flushBullets(idx);return;}
  const h=/^#{1,4}\s+(.+)$/.exec(line);
  if(h){flushBullets(idx);blocks.push(<h4 key={'h-'+idx} className="update-notes-heading">{renderInline(h[1])}</h4>);return;}
  const li=/^[-*•]\s+(.+)$/.exec(line);
  if(li){bullets.push(li[1]);return;}
  flushBullets(idx);
  blocks.push(<p key={'p-'+idx} className="update-notes-para">{renderInline(line)}</p>);
 });
 flushBullets('end');
 if(!blocks.length)return <p className="update-notes-para">Includes stability improvements, bug fixes, and performance enhancements.</p>;
 return <div className="update-notes-rendered">{blocks}</div>;
}

export function UpdateModal({info,onDownload,onCancelDownload,onApplyRestart,onClose}){
 if(!info)return null;
 const st=info.status||'available';
 const isDownloading=st==='downloading';
 const isVerifying=st==='verifying';
 const isReady=st==='ready';
 const isPaused=st==='paused';
 const isInstalling=st==='installing';
 const isError=st==='error';
 const totalLabel=formatMB(info.totalBytes);
 const doneLabel=formatMB(info.downloadedBytes);

 return <div className="setup-wizard-backdrop" role="dialog" aria-modal="true" aria-labelledby="update-modal-title" onKeyDown={e=>{if(e.key==='Escape'&&!isInstalling)onClose?.();}}>
  <div className="setup-wizard-modal update-modal-box">
   <header className="setup-wizard-header">
    <div>
     <span className="badge">DESKPILOT SOFTWARE UPDATE</span>
     <h2 id="update-modal-title">
      {isReady?`DeskPilot v${info.latestVersion} is ready to install`
       :isInstalling?`Installing DeskPilot v${info.latestVersion}…`
       :isDownloading?`Downloading DeskPilot v${info.latestVersion}…`
       :isVerifying?'Verifying update integrity…'
       :isPaused?'Update download paused'
       :`DeskPilot v${info.latestVersion} is available`}
     </h2>
     <p>Current version: <strong>v{info.currentVersion}</strong> ➔ New version: <strong>v{info.latestVersion}</strong>{totalLabel?` · ${totalLabel}`:''}</p>
    </div>
    {!isInstalling&&<button type="button" className="secondary compact-btn setup-close-btn" aria-label="Close" onClick={onClose}>✕</button>}
   </header>

   {(isDownloading||isVerifying||isPaused||isReady||isInstalling)&&<div className="update-progress-panel">
    <div className="update-progress-bar">
     <div className="update-progress-fill" style={{width:`${isReady||isInstalling?100:(info.percent||0)}%`}}/>
    </div>
    <div className="update-progress-meta">
     <span>
      {isDownloading?`${info.percent||0}%${doneLabel&&totalLabel?` (${doneLabel} / ${totalLabel})`:''}`
       :isVerifying?'Checking SHA-256 cryptographic checksum…'
       :isReady?'✓ 100% downloaded & SHA-256 verified'
       :isInstalling?'Closing DeskPilot and launching installer…'
       :`Paused at ${info.percent||0}%${doneLabel?` (${doneLabel} saved)`:''}`}
     </span>
     {info.verifiedSha256&&<code className="update-sha-chip">SHA-256: {info.verifiedSha256.slice(0,12)}…</code>}
    </div>
   </div>}

   {isReady&&<div className="update-ready-notice">
    <strong>What happens when you click Restart &amp; Install:</strong>
    <ul>
     <li>DeskPilot closes for about <strong>30–60 seconds</strong> while a progress window installs <strong>v{info.latestVersion}</strong> into <code>{info.installDir||'your DeskPilot folder'}</code>.</li>
     <li>DeskPilot <strong>reopens automatically</strong> when finished and shows what&apos;s new.</li>
     <li>All your encrypted API keys, local models, and chat history stay 100% intact.</li>
    </ul>
   </div>}

   {info.releaseNotes&&<details className="update-notes-box" open={st==='available'||isReady}>
    <summary>What&apos;s new in v{info.latestVersion}</summary>
    <ReleaseNotesView notes={info.releaseNotes}/>
   </details>}

   {!info.error&&info.statusMessage&&isPaused&&<p role="status" className="update-paused-notice">⏸ {info.statusMessage}</p>}
   {info.error&&<p role="alert" className="error">{info.error}</p>}

   <div className="setup-wizard-actions">
    {(st==='available'||isError)&&<button type="button" onClick={onDownload}>⬇ Download Update ({totalLabel||'~155 MB'})</button>}
    {isPaused&&<button type="button" onClick={onDownload}>↻ Resume Download</button>}
    {isDownloading&&<>
     <button type="button" className="secondary" onClick={onClose}>Hide to Background</button>
     <button type="button" className="secondary" onClick={onCancelDownload}>Pause / Cancel</button>
    </>}
    {isReady&&<>
     <button type="button" onClick={onApplyRestart}>↻ Restart &amp; Install Update Now</button>
     <button type="button" className="secondary" onClick={onClose}>Install Later</button>
    </>}
    {(st==='available'||isPaused||isError)&&<button type="button" className="secondary" onClick={onClose}>Later</button>}
    {info.releaseUrl&&<a className="setup-inline-link" style={{marginLeft:'auto',alignSelf:'center'}} href={info.releaseUrl} target="_blank" rel="noopener noreferrer">Open on GitHub ↗</a>}
   </div>
  </div>
 </div>;
}

export function JustUpdatedModal({justUpdated,onDismiss}){
 if(!justUpdated)return null;
 const ok=justUpdated.succeeded!==false;
 return <div className="setup-wizard-backdrop" role="dialog" aria-modal="true" aria-labelledby="just-updated-title" onKeyDown={e=>{if(e.key==='Escape')onDismiss?.();}}>
  <div className="setup-wizard-modal update-modal-box">
   <header className="setup-wizard-header">
    <div>
     <span className="badge">{ok?'UPDATE COMPLETE':'UPDATE CHECK'}</span>
     <h2 id="just-updated-title">{ok?`🎉 DeskPilot updated to v${justUpdated.currentVersion}`:`Update to v${justUpdated.toVersion} did not finish`}</h2>
     <p>{ok?`Successfully upgraded from v${justUpdated.fromVersion||'previous'} to v${justUpdated.currentVersion}. All your API keys and chat history were preserved.`:`DeskPilot is still running v${justUpdated.currentVersion} instead of v${justUpdated.toVersion}. Try running the update again or downloading the installer directly from GitHub.`}</p>
    </div>
    <button type="button" className="secondary compact-btn setup-close-btn" aria-label="Close" onClick={onDismiss}>✕</button>
   </header>

   {ok&&justUpdated.releaseNotes&&<div className="update-notes-box">
    <strong className="update-notes-title">What&apos;s new in v{justUpdated.currentVersion}</strong>
    <ReleaseNotesView notes={justUpdated.releaseNotes}/>
   </div>}

   <div className="setup-wizard-actions">
    <button type="button" onClick={onDismiss}>{ok?'Awesome, let’s go!':'Dismiss'}</button>
    {justUpdated.releaseUrl&&<a className="setup-inline-link" style={{marginLeft:'auto',alignSelf:'center'}} href={justUpdated.releaseUrl} target="_blank" rel="noopener noreferrer">Full release notes ↗</a>}
   </div>
  </div>
 </div>;
}
