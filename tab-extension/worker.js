importScripts('page-controls.js','page-forms.js');
const HOST='com.pcvoiceagent.tabs';
let CONNECTION_ID=crypto.randomUUID();
async function resolvePersistentConnectionId(){
 try{
  if(chrome?.storage?.session?.get&&chrome?.storage?.session?.set){
   const s=await chrome.storage.session.get('connectionId');
   if(s?.connectionId&&/^[a-f0-9-]{36}$/i.test(s.connectionId)){CONNECTION_ID=s.connectionId;return CONNECTION_ID;}
   await chrome.storage.session.set({connectionId:CONNECTION_ID});
  }
 }catch{}
 return CONNECTION_ID;
}
async function digest(text){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(b=>b.toString(16).padStart(2,'0')).join('');}
let queue=Promise.resolve(),port=null;
const SAFE_QUERY_KEYS=new Set(['v','q','search_query','id','tab','page','view','list','p','s']);
function clean(url){
 const u=new URL(url);u.username='';u.password='';u.hash='';
 if(u.search){
  const kept=[];
  for(const [k,val] of u.searchParams.entries()){
   if(SAFE_QUERY_KEYS.has(String(k).toLowerCase())&&!/secret|token|auth|key|password|session|code|sig/i.test(String(val))){
    kept.push(encodeURIComponent(k)+'='+encodeURIComponent(String(val).slice(0,120)));
   }
  }
  u.search=kept.length?'?'+kept.join('&'):'';
 }
 return u.href.slice(0,2000);
}
async function command(c){
 await resolvePersistentConnectionId();
 const {enabled=false,control=false}=await chrome.storage.local.get(['enabled','control']);
 let result={id:c.id,ok:false,error:'Personal tab control is disabled or command expired.'};
 const readingCommand=['read','observe','draft','forms','form_read','ready','discover'].includes(c.kind);
 if(enabled&&!control&&!readingCommand)result.error='BROWSER_CONTROL_REQUIRED: Enable tab control in this extension.';
 if(enabled&&(control||readingCommand)&&c.expires*1000>Date.now())try{
  const {browserSessionId}=await chrome.storage.local.get('browserSessionId');
  if(c.browser_session_id&&c.browser_session_id!==browserSessionId)throw Error('INVALID_TARGET: Command belongs to another Chrome profile session.');
  if(c.connection_id&&c.connection_id!==CONNECTION_ID)throw Error('BROWSER_DISCONNECTED: Browser connection changed.');
  let tab;
  if(c.kind==='interaction_permission'){
   tab=await chrome.tabs.get(c.tab.id);
   if(tab.incognito||tab.windowId!==c.tab.windowId||(c.tab.url_key ? await digest(tab.url)!==c.tab.url_key : clean(tab.url)!==c.tab.url)||!/^https?:/.test(tab.url))throw Error('INVALID_TARGET: Permission target changed.');
   const origin=new URL(tab.url).origin,spec=JSON.parse(c.text||'{}');
   if(spec.origin!==origin||typeof spec.enabled!=='boolean'||!/^owner-[a-f0-9]{24}$/.test(spec.approval_id||''))throw Error('PERMISSION_REQUIRED: Exact owner-approved origin is required.');
   if(!await chrome.permissions.contains({origins:[origin+'/*']}))throw Error('HOST_PERMISSION_REQUIRED: Chrome site access is withheld. Approve it in Chrome first.');
   const {interactionSites={}}=await chrome.storage.local.get('interactionSites');
   if(spec.enabled)interactionSites[origin]=true;else delete interactionSites[origin];
   await chrome.storage.local.set({interactionSites});
   const saved=(await chrome.storage.local.get('interactionSites')).interactionSites||{};
   if(!!saved[origin]!==spec.enabled)throw Error('VERIFICATION_FAILED: Website interaction setting was not saved.');
   await publish({id:c.id,ok:true,verified:true,content:{origin,interaction:spec.enabled,approval_id:spec.approval_id}});return;
  }
  if(c.kind==='discover'){
   const spec=JSON.parse(c.text||'{}');
   if(typeof (spec.query||'')!=='string'||(spec.query||'').length>200||!Number.isInteger(spec.offset||0)||(spec.offset||0)<0)throw Error('INVALID_QUERY: Use a bounded navigation query.');
   const all=(await chrome.tabs.query({})).filter(t=>!t.incognito),counts=new Map();for(const t of all)counts.set(t.windowId,(counts.get(t.windowId)||0)+1);
   const supported=all.filter(t=>/^https?:/.test(t.url||'')||((spec.active_only||spec.tab_id!==undefined)&&/^chrome:|^edge:|^brave:/.test(t.url||'')));const terms=(spec.query||'').toLowerCase().split(/\s+/).filter(Boolean);
   let matches=supported.filter(t=>(spec.window_id===undefined||t.windowId===spec.window_id)&&terms.every(x=>(t.title+' '+clean(t.url)).toLowerCase().includes(x)));
   if(spec.active_only){matches=matches.filter(t=>t.active);let last;try{last=await chrome.windows.getLastFocused();}catch{}if(matches.some(t=>t.windowId===last?.id))matches=matches.filter(t=>t.windowId===last.id);}
   if(spec.tab_id!==undefined)matches=matches.filter(t=>t.id===spec.tab_id);
   if(spec.position!==undefined){let windows=[...new Set(matches.map(t=>t.windowId))];if(windows.length>1){await publish({id:c.id,ok:true,verified:true,content:{needs_window:true,windows:windows.slice(0,24).map(id=>({window_id:id,title:(all.find(t=>t.windowId===id&&t.active)?.title||'Browser window').slice(0,100)})),window_count:windows.length,tabs:[],match_count:matches.length}});return;}matches=matches.filter(t=>spec.position==='last'?t.index===counts.get(t.windowId)-1:t.index===Number(spec.position)-1);}
   matches.sort((a,b)=>a.windowId-b.windowId||a.index-b.index);
   const revision=await digest(JSON.stringify(matches.map(t=>[t.id,t.windowId,t.index,t.url,t.title])));
   if(spec.revision&&spec.revision!==revision)throw Error('DISCOVERY_CHANGED: Refresh navigation choices; no selection occurred.');
   const rows=[];for(const t of matches.slice(spec.offset||0,(spec.offset||0)+12))rows.push({id:t.id,windowId:t.windowId,index:t.index,window_tab_count:counts.get(t.windowId),active:t.active,loading:t.status==='loading',title:(t.title||'').slice(0,500),url:clean(t.url),url_key:await digest(t.url)});
   await publish({id:c.id,ok:true,verified:true,content:{tabs:rows,match_count:matches.length,next_offset:(spec.offset||0)+12<matches.length?(spec.offset||0)+12:null,revision,inventory_total:supported.length,complete:true}});return;
  }
  if(['forms','form_read','form_patch','form_upload','form_click','form_create','form_close'].includes(c.kind)){
   tab=await chrome.tabs.get(c.tab.id);
   if(tab.incognito||tab.windowId!==c.tab.windowId||(c.tab.url_key ? await digest(tab.url)!==c.tab.url_key : clean(tab.url)!==c.tab.url))throw Error('STALE_FORM: Tab changed. Inspect forms again.');
   const before=tab.url,origin=new URL(before).origin;
   const {interactionSites={}}=await chrome.storage.local.get('interactionSites');
   const readOnlyForm=['forms','form_read'].includes(c.kind);
   if(!await chrome.permissions.contains({origins:[origin+'/*']}))throw Error('HOST_PERMISSION_REQUIRED: Allow Chrome site access for reading.');
   if(!readOnlyForm&&!interactionSites[origin])throw Error('PERMISSION_REQUIRED: Enable interaction for this website.');
   const allowed_origins=readOnlyForm?[origin]:[];
   for(const site of Object.keys(interactionSites))if(interactionSites[site]&&await chrome.permissions.contains({origins:[site+'/*']}))allowed_origins.push(site);
   const spec={...JSON.parse(c.text||'{}'),allowed_origins,reading_only:readOnlyForm},kind={forms:'list',form_read:'read',form_patch:'patch',form_upload:'upload',form_click:'click',form_create:'create',form_close:'close'}[c.kind];
   const target=c.kind==='forms'?{tabId:tab.id,allFrames:true}:{tabId:tab.id,documentIds:[spec.chrome_document_id]};
   const rows=await chrome.scripting.executeScript({target,world:'ISOLATED',func:pageForms,args:[kind,spec]});
   if((await chrome.tabs.get(tab.id)).url!==before)throw Error('PAGE_UNAVAILABLE: Tab navigated during form operation; inspect before any retry.');
   let content;
   if(c.kind==='forms')content={truncated_frames:rows.length>6,frames:rows.slice(0,6).map(r=>({frame_id:r.frameId,chrome_document_id:r.documentId,...(r.result||{error:'NO_SCRIPT_RESULT: Frame returned no result.'})})),note:'Only permitted frame origins are readable; form values are bounded and explicit.'};
   else{
    const row=rows.find(r=>r.documentId===spec.chrome_document_id&&r.frameId===spec.frame_id);
    content=row?.result;
    if(!content)throw Error('NO_SCRIPT_RESULT: Exact document/frame returned no result. Inspect forms; do not replay a mutation.');
    if(content.error&&!content.changed_fields?.length&&!['form_patch','form_upload','form_click'].includes(c.kind))throw Error(content.error);
    content={...content,frame_id:row.frameId,chrome_document_id:row.documentId};
   }
   await publish({id:c.id,ok:true,verified:content.verified===true,tab_id:tab.id,window_id:tab.windowId,content});return;
  }else if(['observe','click','fill','compose','draft','act'].includes(c.kind)){
   tab=await chrome.tabs.get(c.tab.id);
   if(tab.incognito||tab.windowId!==c.tab.windowId||(c.tab.url_key ? await digest(tab.url)!==c.tab.url_key : clean(tab.url)!==c.tab.url))throw Error('Tab changed. Refresh observations.');
   const before=tab.url,origin=new URL(before).origin;
   const {interactionSites={}}=await chrome.storage.local.get('interactionSites');
   const reading=['observe','draft'].includes(c.kind);
   if(!await chrome.permissions.contains({origins:[origin+'/*']}))throw Error('HOST_PERMISSION_REQUIRED: Chrome site access is required.');
   if(!reading&&!interactionSites[origin])throw Error('PERMISSION_REQUIRED: Enable interaction on this website.');
   if(/(^|\.)supabase\.com$/.test(new URL(before).hostname))throw Error('Use the reviewed SQL panel for Supabase actions.');
   const rows=await chrome.scripting.executeScript({target:{tabId:tab.id},func:pageControls,args:[c.kind,c.ref||'',c.text||'']});
   if((await chrome.tabs.get(tab.id)).url!==before)throw Error('Tab navigated; action outcome may be uncertain. Observe before retrying.');
   let content=rows[0]?.result;if(content?.error)throw Error(content.error);if(!content)throw Error('NO_SCRIPT_RESULT: No page result returned. Refresh the tab observation; do not replay a submit.');
   if(c.kind==='compose'){
    await new Promise(resolve=>setTimeout(resolve,120));
    const spec=JSON.parse(c.text);const after=await chrome.scripting.executeScript({target:{tabId:tab.id},func:pageControls,args:['draft','',JSON.stringify({label:spec.label})]});
    if((await chrome.tabs.get(tab.id)).url!==before)throw Error('Tab navigated during editor verification. Observe before retrying.');
    const actual=after[0]?.result;if(actual?.error)throw Error(actual.error);
    const canonical=x=>String(x??'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();
    if(!actual||canonical(actual.draft)!==canonical(spec.text))throw Error('EDITOR_REJECTED: Editor did not retain the requested content after its update cycle. No send was performed.');
    if(spec.validate_url&&actual.validity?.valid===false)throw Error('INPUT_VALIDATION: The website rejected the entered value: '+actual.validity.message);
    content={...content,text:actual.draft,verified:true,verification:'Text verified after editor update; layout whitespace normalized.'};
   }
   await publish({id:c.id,ok:true,verified:['observe','draft','compose'].includes(c.kind),tab_id:tab.id,window_id:tab.windowId,content});return;
  }else if(c.kind==='read'){
   tab=await chrome.tabs.get(c.tab.id);
   if(tab.incognito||tab.windowId!==c.tab.windowId||(c.tab.url_key ? await digest(tab.url)!==c.tab.url_key : clean(tab.url)!==c.tab.url))throw Error('Tab changed. Refresh observations.');
   const before=tab.url;const origin=new URL(before).origin+'/*';
   if(!await chrome.permissions.contains({origins:[origin]}))throw Error('HOST_PERMISSION_REQUIRED: Chrome site access is required for reading.');
   const spec=c.text?JSON.parse(c.text):{};const result=await chrome.scripting.executeScript({target:{tabId:tab.id},func:pageText,args:[spec.scope||'page']});
   if((await chrome.tabs.get(tab.id)).url!==before)throw Error('Tab navigated during reading. Retry with fresh observations.');
   const content=result[0]?.result;if(content?.error)throw Error(content.error);if(!content)throw Error('NO_SCRIPT_RESULT: No page content returned.');
   if(spec.scope==='page_note'){
    if(spec.current){
     const fresh=await chrome.tabs.get(tab.id),win=await chrome.windows.getLastFocused();
     if(!fresh.active||fresh.windowId!==win.id||fresh.url!==before)throw Error('The current tab changed. Name the tab and try again.');
    }
    const offset=spec.offset??0;
    if(!Number.isSafeInteger(offset)||offset<0)throw Error('Invalid page offset.');
    const chars=Array.from(content.text);
    const sha256=await digest(content.text);
    if(spec.sha256 && spec.sha256!==sha256)throw Error('The page changed during reading. Retry on a stable page.');
    if(spec.document && spec.document!==result[0].documentId)throw Error('The tab was reloaded during reading.');
    if(offset>=chars.length)throw Error('Page offset is outside the document.');
    const chunk=chars.slice(offset,offset+16000).join('');
    const packet={scope:'page_note',offset,total:chars.length,text:chunk,sha256,document:result[0].documentId||'',title:content.title};
    await publish({id:c.id,ok:true,verified:true,tab_id:tab.id,window_id:tab.windowId,content:packet});return;
   }
   await publish({id:c.id,ok:true,verified:true,tab_id:tab.id,window_id:tab.windowId,content});return;
  }else if(c.kind==='capture'){
   const check=async()=>{
    const t=await chrome.tabs.get(c.tab.id);
    if(t.incognito||t.windowId!==c.tab.windowId||!/^https?:/.test(t.url)||await digest(t.url)!==c.tab.url_key)throw Error('Capture target changed.');
    return t;
   };
   tab=await check();
   if(!await chrome.permissions.contains({origins:['<all_urls>']}))throw Error('Enable tab screenshots in the extension popup first.');
   await chrome.tabs.update(tab.id,{active:true});
   await chrome.windows.update(tab.windowId,{focused:true});
   const before=await check();
   if(!before.active||before.status!=='complete')throw Error('Tab is still loading. Retry after it finishes.');
   let image=await chrome.tabs.captureVisibleTab(tab.windowId,{format:'jpeg',quality:65});
   if(!(await check()).active)throw Error('Tab changed during capture.');
   if(image.length>236000){
    const bitmap=await createImageBitmap(await (await fetch(image)).blob());
    try{
     const ratio=Math.min(1,1280/bitmap.width);
     const canvas=new OffscreenCanvas(Math.max(1,Math.round(bitmap.width*ratio)),Math.max(1,Math.round(bitmap.height*ratio)));
     canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
     const blob=await canvas.convertToBlob({type:'image/jpeg',quality:.55});
     const bytes=new Uint8Array(await blob.arrayBuffer());
     let raw='';
     for(let offset=0;offset<bytes.length;offset+=8192)raw+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
     image='data:image/jpeg;base64,'+btoa(raw);
    }finally{bitmap.close();}
   }
   if(!image.startsWith('data:image/jpeg;base64,')||image.length>236000)throw Error('Screenshot exceeds the bridge size limit.');
   await publish({id:c.id,ok:true,verified:true,tab_id:tab.id,window_id:tab.windowId,content:{jpeg:image.split(',')[1]}});return;
  }else if(c.kind==='close'){
   tab=await chrome.tabs.get(c.tab.id);
   if(tab.incognito||tab.windowId!==c.tab.windowId||(c.tab.url_key ? await digest(tab.url)!==c.tab.url_key : clean(tab.url)!==c.tab.url))throw Error('INVALID_TARGET: Tab changed.');
   const origin=new URL(tab.url).origin;const {interactionSites={}}=await chrome.storage.local.get('interactionSites');
   if(!interactionSites[origin]||!await chrome.permissions.contains({origins:[origin+'/*']}))throw Error('PERMISSION_REQUIRED: Interaction is off for this website.');
   const observed=await chrome.scripting.executeScript({target:{tabId:tab.id},func:pageForms,args:['list',{allowed_origins:[origin]}]});
   if(!observed[0]?.result||observed[0].result.error)throw Error('UNSAVED_FORM: Cannot establish whether this tab has unsaved work. No tab was closed. Review unsaved work before requesting closure again.');
   if(observed[0].result.forms?.some(f=>f.has_unsaved_values!==false))throw Error('UNSAVED_FORM: Populated forms are present. No tab was closed because its contents may be unsaved.');
   await chrome.tabs.remove(tab.id);
   const remaining=await chrome.tabs.query({windowId:tab.windowId});
   if(remaining.some(t=>t.id===tab.id))throw Error('CLOSE_NOT_VERIFIED: The requested tab is still present.');
   await publish({id:c.id,ok:true,verified:true,tab_id:tab.id,window_id:tab.windowId,content:{closed:true,absent_after:true,closed_tab_id:tab.id}});return;
  }else if(c.kind==='ready'){
   tab=await chrome.tabs.get(c.tab.id);
   if(tab.incognito||tab.windowId!==c.tab.windowId||(c.tab.url_key ? await digest(tab.url)!==c.tab.url_key : clean(tab.url)!==c.tab.url))throw Error('PAGE_UNAVAILABLE: The requested tab changed.');
   const origin=new URL(tab.url).origin;const {interactionSites={}}=await chrome.storage.local.get('interactionSites');
   if(!await chrome.permissions.contains({origins:[origin+'/*']}))throw Error('HOST_PERMISSION_REQUIRED: Chrome site access is required for reading.');
   const rows=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>({ready:document.readyState==='complete'&&!!document.body,title:document.title})});
   await publish({id:c.id,ok:true,verified:true,tab_id:tab.id,content:{...rows[0]?.result,document_id:rows[0]?.documentId,ready:tab.status==='complete'&&rows[0]?.result?.ready===true}});return;
  }else if(c.kind==='reload'){
   tab=await chrome.tabs.get(c.tab.id);
   if(tab.incognito||tab.windowId!==c.tab.windowId||(c.tab.url_key ? await digest(tab.url)!==c.tab.url_key : clean(tab.url)!==c.tab.url))throw Error('Tab changed. Refresh observations.');
   const origin=new URL(tab.url).origin;const {interactionSites={}}=await chrome.storage.local.get('interactionSites');
   const reading=['observe','draft'].includes(c.kind);
   if(!await chrome.permissions.contains({origins:[origin+'/*']}))throw Error('HOST_PERMISSION_REQUIRED: Chrome site access is required.');
   if(!reading&&!interactionSites[origin])throw Error('PERMISSION_REQUIRED: Enable interaction on this website.');
   await chrome.tabs.reload(tab.id);await publish({id:c.id,ok:true,verified:false,tab_id:tab.id,content:{status:'dispatched',reload_requested:true,note:'Reload requested; inspect after loading. Unsaved editor changes may be lost. Do not replay sends.'}});return;
  }else if(c.kind==='select'){
   tab=await chrome.tabs.get(c.tab.id);
   const positional=JSON.parse(c.text||'{}');
   if(Number.isInteger(positional.expected_index)&&(tab.index!==positional.expected_index||(await chrome.tabs.query({windowId:tab.windowId})).length!==positional.expected_window_count))throw Error('INVALID_TARGET: Tab positions changed. Refresh inventory before positional selection.');
   if(tab.incognito||tab.windowId!==c.tab.windowId||(c.tab.url_key ? await digest(tab.url)!==c.tab.url_key : clean(tab.url)!==c.tab.url))throw Error('Tab changed. Refresh observations.');
   if(c.tab.url_key&&await digest(tab.url)!==c.tab.url_key)throw Error('INVALID_TARGET: The tab destination changed. Refresh navigation choices.');
   await chrome.tabs.update(tab.id,{active:true});try{await chrome.windows.update(tab.windowId,{focused:true});}catch{}
   tab=await chrome.tabs.get(tab.id);const win=await chrome.windows.get(tab.windowId);
   if(!tab.active||tab.id!==c.tab.id||tab.windowId!==c.tab.windowId||(c.tab.url_key ? await digest(tab.url)!==c.tab.url_key : clean(tab.url)!==c.tab.url)||c.tab.url_key&&await digest(tab.url)!==c.tab.url_key)throw Error('VERIFICATION_FAILED: The selected tab identity was not retained.');
   await publish({id:c.id,ok:true,verified:true,tab_id:tab.id,window_id:tab.windowId,content:{tab_selected:true,window_focused:!!win.focused,note:win.focused?'Tab and window selected.':'Tab selected; Windows did not foreground Chrome. Permitted DOM observation and interaction can continue without foreground focus.'}});return;
  }else if(c.kind==='open'){
   const u=new URL(c.url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('Invalid URL');
   tab=await chrome.tabs.create({url:c.url,active:true,...(Number.isInteger(c.windowId)?{windowId:c.windowId}:{})});
   if(!Number.isInteger(tab.id))throw Error('Chrome did not create the tab.');
   try{await chrome.windows.update(tab.windowId,{focused:true});}catch{}
   const created=await chrome.tabs.get(tab.id),win=await chrome.windows.get(tab.windowId);
   if(!created.active||created.windowId!==tab.windowId)throw Error('VERIFICATION_FAILED: New-tab activation was not confirmed. Do not repeat creation.');
   result={id:c.id,ok:true,verified:true,tab_id:tab.id,window_id:tab.windowId,content:{tab_created:true,tab_selected:true,window_focused:!!win.focused,page_loading:created.status==='loading'}};await publish(result);return;
  }else throw Error('Unknown navigation command');
  result={id:c.id,ok:true,verified:true,tab_id:tab.id,window_id:tab.windowId};
 }catch(e){const message=String(e.message);result={id:c.id,ok:false,error:/Cannot access contents|Missing host permission|not allowed to access/i.test(message)?'HOST_PERMISSION_REQUIRED: Chrome has withheld site access. Approve access in Chrome first.':message.slice(0,300)};}
 await publish(result);
}
function connect(){
 if(port)return port;
 port=chrome.runtime.connectNative(HOST);
 port.onMessage.addListener(async message=>{
  if(message.command)await command(message.command);
  else if(message.ok){const s=await chrome.storage.local.get(['enabled','control']);await chrome.storage.local.set({status:s.enabled?(s.control?'Tab sharing and navigation enabled':'Sharing and requested reading enabled; navigation off'):'Sharing off',updated:Date.now()});}
 });
 port.onDisconnect.addListener(()=>{const reason=chrome.runtime.lastError?.message;port=null;chrome.storage.local.set({status:'Connection unavailable. Run Install-Tab-Bridge.ps1 with this extension ID.'});});
 return port;
}
async function publish(result){
 await resolvePersistentConnectionId();
 if(result&&new TextEncoder().encode(JSON.stringify(result)).length>250000)result={id:result.id,ok:false,error:'FORM_LIMIT: Result exceeds the bounded bridge size. Narrow the observation; no mutation should be replayed.'};
 const {enabled=false,control=false}=await chrome.storage.local.get(['enabled','control']);
 let {browserSessionId}=await chrome.storage.local.get('browserSessionId');
 if(!browserSessionId){browserSessionId=crypto.randomUUID();await chrome.storage.local.set({browserSessionId});}
 const {interactionSites={},browserName='Chrome',profileLabel=''}=await chrome.storage.local.get(['interactionSites','browserName','profileLabel']);
 const tabs=[],all=enabled?(await chrome.tabs.query({})).filter(t=>!t.incognito):[],counts=new Map();
 for(const t of all)counts.set(t.windowId,(counts.get(t.windowId)||0)+1);
 let focused;try{focused=(await chrome.windows?.getLastFocused?.())?.id;}catch{}
 const supported=all.filter(t=>/^https?:/.test(t.url||'')).sort((a,b)=>Number(b.active)-Number(a.active)),permissions=new Map();
 const origins=[...new Set(supported.slice(0,500).map(t=>new URL(t.url).origin))];
 await Promise.all(origins.map(async origin=>permissions.set(origin,await chrome.permissions.contains({origins:[origin+'/*']}))));
 for(const t of supported.slice(0,500)){
  const origin=new URL(t.url).origin,reading=permissions.get(origin);
  tabs.push({pinned:!!t.pinned,discarded:!!t.discarded,id:t.id,windowId:t.windowId,...(Number.isInteger(t.index)?{index:t.index,window_tab_count:counts.get(t.windowId)}:{}),windowFocused:t.windowId===focused,title:(t.title||'').slice(0,500),url:clean(t.url),url_key:await digest(t.url),active:t.active,capabilities:{origin,reading,interaction:!!interactionSites[origin]&&reading&&control,adapter_version:'0.33.4',permission_protocol:1,actions:reading&&control&&interactionSites[origin]?['read','inspect_forms','read_form','patch_form','artifact_upload','select','reload','close']:reading?['read','inspect_forms','read_form',...(control?['select']:[])]:control?['select']:[],frames:'explicit permitted origins only',sending:false}});
 }
 let inventoryBytes=0;const safeTabs=[];for(const tab of tabs){const size=new TextEncoder().encode(JSON.stringify(tab)).length+1;if(inventoryBytes+size>700000)break;safeTabs.push(tab);inventoryBytes+=size;}
 try{connect().postMessage({tabs:safeTabs,normal_tab_count:all.length,normal_window_count:counts.size,sharing:enabled,inventory_total:supported.length,inventory_truncated:safeTabs.length<supported.length,browser_session_id:browserSessionId,connection_id:CONNECTION_ID,browser_name:browserName,profile_label:profileLabel.slice(0,80),control:enabled&&control,stream:true,...(result?{result}:{})});}
 catch(e){port=null;await chrome.storage.local.set({status:'Connection unavailable. Refresh connection after installing the bridge.'});}
}
let refreshPending=false;function schedule(){if(refreshPending)return queue;refreshPending=true;queue=queue.catch(()=>{}).then(async()=>{refreshPending=false;await publish();});return queue;}
chrome.runtime.onInstalled.addListener(()=>{chrome.alarms.create('refresh',{periodInMinutes:0.5});schedule();});
chrome.runtime.onStartup.addListener(()=>{chrome.alarms.create('refresh',{periodInMinutes:0.5});schedule();});
chrome.alarms.onAlarm.addListener(schedule);
chrome.storage.onChanged.addListener(changes=>{if(['enabled','control','interactionSites'].some(k=>k in changes))schedule();});
for(const event of [chrome.permissions.onAdded,chrome.permissions.onRemoved,chrome.tabs.onUpdated,chrome.tabs.onRemoved,chrome.tabs.onActivated,chrome.tabs.onCreated,chrome.tabs.onMoved,chrome.tabs.onAttached,chrome.tabs.onDetached,chrome.windows?.onFocusChanged].filter(Boolean))event.addListener(schedule);
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{if(sender.id!==chrome.runtime.id||sender.tab)return;if(msg.type==='refresh'){schedule().then(()=>reply({ok:true}));return true;}});
