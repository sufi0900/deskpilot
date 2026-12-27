const {execFile}=require('node:child_process');
const path=require('node:path');
async function inspect(scope,selector){
 const {stdout}=await require('node:util').promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'inspect-tabs.ps1'),scope,...(selector?[Buffer.from(JSON.stringify(selector)).toString('base64')]:[])],{windowsHide:true,timeout:12000,maxBuffer:1024*1024});
 return JSON.parse(stdout);
}
function describe(rows,scope,name){
 const safeRows=Array.isArray(rows)?rows:[];
 const q=String(name||'').trim().toLowerCase();
 const matchedItems=[];
 for(const w of safeRows){
  const wTabs=Array.isArray(w.tabs)?w.tabs:[];
  for(const t of wTabs){
   const cleanT=String(t).replace(/\s*-\s*Memory\s+usage\s*-\s*[\d.]+\s*[KMG]?B\s*$/i,'').trim();
   if(!q||cleanT.toLowerCase().includes(q)){
    matchedItems.push({tab:cleanT,process:w.process||'browser',windowTitle:w.title||''});
   }
  }
  if(q&&w.title&&String(w.title).toLowerCase().includes(q)&&!wTabs.some(t=>String(t).toLowerCase().includes(q))){
   const cleanWin=String(w.title).replace(/\s+-\s+(?:Google\s+Chrome|Microsoft\u200b?\s+Edge|Brave|Mozilla\s+Firefox|Notepad).*$/i,'').trim();
   if(cleanWin)matchedItems.push({tab:cleanWin,process:w.process||'browser',windowTitle:w.title});
  }
 }
 const matches=matchedItems.map(m=>m.tab);
 const unknown=safeRows.filter(w=>w.partial||!(Array.isArray(w.tabs)&&w.tabs.length)).length;
 const label=scope==='browser'?'browser':scope==='explorer_tabs'?'File Explorer':'Notepad';
 const heading=name?(matches.length?'Found '+matches.length+' accessible match(es) for '+name:'No accessible match for '+name):
  'Observed '+safeRows.length+' '+label+' window(s) and '+matches.length+' accessible tab(s)';
 const detailLines=name
  ?matchedItems.map((m,idx)=>`${idx+1}. **${m.tab}** (${m.process})`)
  :safeRows.map((w,wi)=>`**Window ${wi+1} (${w.process||'browser'} — ${w.title||'Window'}, ${Array.isArray(w.tabs)?w.tabs.length:0} tabs):**\n`+(Array.isArray(w.tabs)&&w.tabs.length?w.tabs.map((t,ti)=>`${ti+1}. ${String(t).replace(/\s*-\s*Memory\s+usage\s*-\s*[\d.]+\s*[KMG]?B\s*$/i,'').trim()}`).join('\n'):'- tab list unavailable'));
 let notepadContentLines=[];
 if(scope==='notepad'){
  try{
   const {readWindows11NotepadTabStateFiles}=require('./aci-world-state-index.cjs');
   const tabStates=readWindows11NotepadTabStateFiles();
   if(tabStates.length>0){
    notepadContentLines=[
     'Inside Notepad Tab Content Previews ('+tabStates.length+' active state buffer(s)):',
     ...tabStates.slice(0,10).map((ts,i)=>`${i+1}. **${ts.title}** (${ts.isSaved?ts.savedPath:'Unsaved Buffer'}): "${ts.contentPreview.replace(/\s+/g,' ').slice(0,140)}"`)
    ];
   }
  }catch{}
 }
 return {
  ok:!unknown||matches.length>0,
  action_performed:'world_state_inventory',
  matches:matchedItems,
  summary:[
   heading+'.',
   ...detailLines,
   ...notepadContentLines,
   (!name&&unknown)?'The exact total is unknown because some windows exposed an incomplete tab list.':''
  ].filter(Boolean).join('\n')
 };
}
let snapshot=[], expires=0, pending;
async function backgroundWindows(){
 if(Date.now()<expires)return snapshot;
 if(!pending)pending=inspect('all').then(rows=>snapshot=rows.map(w=>({...w,id:'hwnd:'+w.handle}))).catch(()=>snapshot=[]).finally(()=>{expires=Date.now()+10000;pending=null;});
 return pending;
}
module.exports={inspect,describe,backgroundWindows};
