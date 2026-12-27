// Sub-Phases 2I & 2J (Deep): Episodic Multi-Step Task Memory, Parameterized Procedural Workflow Learner (AWM), Named Multi-Tab Workspaces, and Frequent-Website / User Activity Tracker.

function normalizeGoalSignature(goal=''){
 return String(goal||'')
  .toLowerCase()
  .replace(/https?:\/\/[^\s<>")]+/g,'<url>')
  .replace(/\b[a-z]:\\[^\s<>")]+/gi,'<disk_path>')
  .replace(/['"][^'"]{1,80}['"]/g,'<quoted>')
  .replace(/[^\p{L}\p{N}\s<>_-]+/gu,' ')
  .replace(/\s+/g,' ')
  .trim()
  .slice(0,180);
}

function extractDomain(url=''){
 try{
  const u=new URL(String(url||'').trim());
  return u.hostname.toLowerCase().replace(/^www\./,'');
 }catch{
  return '';
 }
}

function recordSiteVisit(frequentSites=[],{url='',title='',action='open'}={}){
 const domain=extractDomain(url);
 if(!domain||domain==='example.com'||domain==='about:blank')return Array.isArray(frequentSites)?frequentSites:[];
 const list=Array.isArray(frequentSites)?structuredClone(frequentSites):[];
 const now=new Date().toISOString();
 const existing=list.find(x=>x.domain===domain);
 if(existing){
  existing.visit_count=(Number(existing.visit_count)||1)+1;
  existing.last_url=String(url||existing.last_url).slice(0,500);
  if(title&&title.trim())existing.title=String(title).trim().slice(0,180);
  existing.last_visited_at=now;
  const acts=Array.isArray(existing.actions)?existing.actions:[];
  if(action&&!acts.includes(action))acts.push(action);
  existing.actions=acts.slice(-8);
 }else{
  list.push({
   domain,
   last_url:String(url).slice(0,500),
   title:String(title||domain).trim().slice(0,180),
   visit_count:1,
   actions:action?[action]:['open'],
   last_visited_at:now
  });
 }
 list.sort((a,b)=>(b.visit_count||0)-(a.visit_count||0)||String(b.last_visited_at||'').localeCompare(String(a.last_visited_at||'')));
 return list.slice(0,30);
}

function resolveSiteShortcut(text='',frequentSites=[]){
 if(!Array.isArray(frequentSites)||!frequentSites.length)return null;
 const s=String(text||'').trim().toLowerCase();
 if(/\b(?:open|visit|go\s+to)\s+(?:my\s+)?(?:most\s+(?:visited|opened|used|frequent)|top|favorite|usual)\s+(?:website|site|page)\b/i.test(s)){
  return frequentSites[0]?.last_url||`https://${frequentSites[0].domain}`;
 }
 for(const item of frequentSites){
  const baseName=item.domain.split('.')[0];
  if(baseName&&baseName.length>=3&&new RegExp(`\\b(?:open|visit|go\\s+to)\\s+(?:my\\s+)?(?:usual\\s+)?${baseName}\\s+(?:site|website|page|tab)\\b`,'i').test(s)){
   return item.last_url||`https://${item.domain}`;
  }
 }
 return null;
}

function extractGoalParameters(goal=''){
 const s=String(goal||'');
 const urls=(s.match(/https?:\/\/[^\s<>")]+/gi)||[]).map(u=>u.replace(/[.,;?!]+$/,''));
 const diskPaths=(s.match(/\b[A-Za-z]:\\[^\s<>")]+/g)||[]).map(p=>p.replace(/[.,;?!]+$/,''));
 const quoted=[];
 const qRx=/['"]([^'"]{1,100})['"]/g;
 let m;
 while((m=qRx.exec(s))!==null){
  if(m[1].trim())quoted.push(m[1].trim());
 }
 return {urls,quoted,diskPaths};
}

function recordSuccessfulWorkflow(recipes=[],{goal='',actions=[],artifacts=[],tabs=[]}={}){
 const list=Array.isArray(recipes)?structuredClone(recipes):[];
 if(!Array.isArray(actions)||actions.length<2)return list;
 const sig=normalizeGoalSignature(goal);
 if(!sig)return list;
 const normalizedSteps=actions.slice(0,25).map(a=>({
  kind:String(a.kind||a.action||'').slice(0,40),
  args:a.args&&typeof a.args==='object'?JSON.parse(JSON.stringify(a.args)):{}
 })).filter(s=>s.kind);
 if(normalizedSteps.length<2)return list;
 const domains=[...new Set(normalizedSteps.map(s=>extractDomain(s.args?.url||'')).filter(Boolean))];
 const params=extractGoalParameters(goal);
 const now=new Date().toISOString();
 const existing=list.find(r=>r.signature===sig||(r.steps_key===JSON.stringify(normalizedSteps.map(s=>s.kind))&&r.domains?.join(',')===domains.join(',')&&domains.length>0));
 if(existing){
  existing.success_count=(Number(existing.success_count)||1)+1;
  existing.last_goal=String(goal).slice(0,240);
  existing.steps=normalizedSteps;
  existing.domains=domains;
  existing.params=params;
  existing.last_used_at=now;
  if(Array.isArray(artifacts)&&artifacts.length)existing.last_artifacts=artifacts.slice(0,5);
 }else{
  list.unshift({
   id:'recipe-'+Math.random().toString(36).slice(2,10),
   signature:sig,
   last_goal:String(goal).slice(0,240),
   steps_key:JSON.stringify(normalizedSteps.map(s=>s.kind)),
   steps:normalizedSteps,
   domains,
   params,
   success_count:1,
   last_used_at:now,
   ...(Array.isArray(artifacts)&&artifacts.length?{last_artifacts:artifacts.slice(0,5)}:{})
  });
 }
 list.sort((a,b)=>(b.success_count||0)-(a.success_count||0)||String(b.last_used_at||'').localeCompare(String(a.last_used_at||'')));
 return list.slice(0,25);
}

function matchProceduralRecipe(text='',recipes=[]){
 if(!Array.isArray(recipes)||!recipes.length)return null;
 const s=String(text||'').trim();
 if(!s)return null;
 // 1. Explicit repeat or parameterized replay of a learned multi-step workflow ("repeat that workflow", "do the same multi-tab copy-paste workflow, but this time for 'Rust async'")
 if(/\b(?:repeat|run|do|execute)\s+(?:that|the\s+same|our\s+last|the\s+previous)\s+(?:multi[- ]?(?:step|tab)\s+)?(?:workflow|task|procedure|copy[- ]?paste(?:\s+workflow|\s+task)?|download\s+and\s+upload(?:\s+workflow|\s+task)?)\b/i.test(s)){
  return recipes[0];
 }
 // 2. Signature match against learned recipes
 const sig=normalizeGoalSignature(s);
 const exact=recipes.find(r=>r.signature===sig);
 if(exact)return exact;
 // 3. Keyword + action-kind overlap for recurring multi-step tasks
 const words=sig.split(/\s+/).filter(w=>w.length>=4&&!['<url>','<quoted>','<disk_path>','open','browser','website','page','tabs'].includes(w));
 if(words.length>=2){
  let best=null,bestScore=0;
  for(const r of recipes){
   const rWords=new Set(String(r.signature||'').split(/\s+/));
   const overlap=words.filter(w=>rWords.has(w)).length;
   const ratio=overlap/Math.max(words.length,1);
   if(overlap>=2&&ratio>=0.65&&overlap>bestScore){
    best=r;
    bestScore=overlap;
   }
  }
  if(best)return best;
 }
 return null;
}

// Sub-Phase 2I-Deep: Parameterized Procedural Recipe Adaptation (Universal A-Z Drives & All Extensions)
function adaptProceduralRecipe(text='',recipe=null){
 if(!recipe||!Array.isArray(recipe.steps)||!recipe.steps.length)return null;
 const s=String(text||'').trim();
 const steps=structuredClone(recipe.steps);
 let adapted=false;

 // Extract new quoted strings or "for/with/using <topic>" parameter overrides
 const quoted=[];
 const qRx=/['"]([^'"]{1,100})['"]/g;
 let m;
 while((m=qRx.exec(s))!==null){
  const val=m[1].trim();
  if(val)quoted.push(val);
 }
 let newTextParam=quoted[0]||'';
 if(!newTextParam){
  const paramTail=/\b(?:but\s+this\s+time\s+(?:for|with|using|on|in|to)|instead\s+(?:for|with|of|to)|again\s+(?:for|with|using|to)|with\s+parameter|for\s+topic|save\s+(?:to|in|as))\s+([A-Za-z0-9_.:/\\ -]{2,120}?)(?:\s+instead\s+of\s+[\s\S]+)?[?!.]*$/i.exec(s);
  if(paramTail&&!/^https?:\/\//i.test(paramTail[1].trim())){
   newTextParam=paramTail[1].trim().replace(/^['"]|['"]$/g,'');
  }
 }

 const explicitDiskPathMatch=/\b([A-Za-z]:\\[^\s<>",;?!]+)/.exec(s);
 const newDiskPath=explicitDiskPathMatch?explicitDiskPathMatch[1].trim():'';

 // Extract any new URLs or domains specified in the replay command
 const rawUrlMatches=s.match(/(?:https?:\/\/[^\s<>“”"\]),]+|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|org|net|io|ai|dev|edu|gov|co)(?:\/[^\s<>“”"\]),]*)?)/gi)||[];
 const newUrls=rawUrlMatches.map(u=>{
  const clean=u.replace(/[.,;?!]+$/,'').trim();
  return /^https?:\/\//i.test(clean)?clean:'https://'+clean;
 });

 if(newTextParam||newDiskPath){
  for(const st of steps){
   if(st.kind==='fill'&&st.args&&typeof st.args==='object'&&newTextParam){
    st.args.text=newTextParam;
    adapted=true;
   }else if(st.kind==='save_to_disk'&&st.args){
    const candidatePath=newDiskPath||newTextParam;
    if(candidatePath&&(/\.[a-z0-9]{1,8}$/i.test(candidatePath)||/\b[A-Za-z]:\\/.test(candidatePath))){
     st.args.file_path=candidatePath;
     adapted=true;
    }
   }else if(st.kind==='open'&&st.args?.url&&/[?&]q=/.test(st.args.url)&&newTextParam){
    try{
     const u=new URL(st.args.url);
     u.searchParams.set('q',newTextParam);
     st.args.url=u.toString();
     adapted=true;
    }catch{}
   }
  }
 }

 if(newUrls.length){
  let urlIdx=0;
  for(const st of steps){
   if(st.kind==='open_tabs'&&st.args&&Array.isArray(st.args.urls)){
    if(newUrls.length>=2){
     st.args.urls=newUrls;
    }else if(st.args.urls.length){
     st.args.urls=[newUrls[0],...st.args.urls.slice(1)];
    }
    adapted=true;
   }else if(st.kind==='open'&&st.args){
    st.args.url=newUrls[Math.min(urlIdx,newUrls.length-1)];
    urlIdx++;
    adapted=true;
   }
  }
 }

 return {
  recipeId:recipe.id,
  adapted,
  newTextParam:newTextParam||newDiskPath||null,
  newUrls,
  steps:steps.map(st=>({action:st.kind,...(st.args||{})}))
 };
}

// Sub-Phase 2I-Deep: Named Multi-Tab Workspaces (save and restore sets of open browser tabs)
function normalizeWorkspaceName(raw=''){
 const clean=String(raw||'')
  .toLowerCase()
  .replace(/\b(?:my|our|the|a|an|open|current|active|browser|saved|tabs?|workspace|group|session|set)\b/gi,' ')
  .replace(/[^\p{L}\p{N}_-]+/gu,'-')
  .replace(/^-+|-+$/g,'')
  .slice(0,48);
 return clean||'default';
}

function saveTabWorkspace(workspaces=[],{name='default',tabs=[]}={}){
 const list=Array.isArray(workspaces)?structuredClone(workspaces):[];
 const cleanTabs=(Array.isArray(tabs)?tabs:[])
  .filter(t=>t&&typeof t.url==='string'&&/^https?:\/\//i.test(t.url))
  .map(t=>({
   url:String(t.url).slice(0,500),
   title:String(t.title||t.url).trim().slice(0,180)
  }));
 if(!cleanTabs.length)return list;
 const deduped=[];
 for(const t of cleanTabs){
  if(!deduped.some(x=>x.url===t.url))deduped.push(t);
 }
 const wsName=normalizeWorkspaceName(name);
 const now=new Date().toISOString();
 const existing=list.find(w=>w.name===wsName);
 if(existing){
  existing.tabs=deduped.slice(0,15);
  existing.updated_at=now;
 }else{
  list.unshift({
   name:wsName,
   tabs:deduped.slice(0,15),
   created_at:now,
   updated_at:now
  });
 }
 return list.slice(0,20);
}

function resolveTabWorkspaceCommand(text='',workspaces=[]){
 const s=String(text||'').trim();
 if(!s)return null;
 // 1. Save current open tabs as a named workspace ("save these open tabs as my research workspace", "save current tabs as workspace coding", "bookmark these open tabs as research")
 const saveMatch=/^(?:save|bookmark|store|memorize)\s+(?:these|the|my|all)?\s*(?:current\s+|open\s+|active\s+)?(?:browser\s+)?tabs\s+(?:as|in|into|to|under)\s+(?:my\s+|the\s+|a\s+)?(?:workspace\s+(?:called\s+|named\s+)?|tab\s+group\s+)?['"]?([a-zA-Z0-9_-]+)(?:\s+workspace|\s+tabs|\s+group)?['"]?[?!.]*$/i.exec(s);
 if(saveMatch){
  return {kind:'save_workspace',name:normalizeWorkspaceName(saveMatch[1])};
 }
 // 2. Restore / reopen a saved workspace ("reopen my research workspace", "restore my research workspace tabs", "open my saved research workspace")
 const restoreMatch=/^(?:reopen|restore|load|open|launch)\s+(?:my\s+|the\s+)?(?:saved\s+)?(?:([a-zA-Z0-9_-]+)\s+)?(?:tab\s+)?workspace(?:\s+tabs)?(?:[\s:]+['"]?([a-zA-Z0-9_-]+)['"]?)?[?!.]*$/i.exec(s);
 if(restoreMatch){
  const requestedName=normalizeWorkspaceName(restoreMatch[1]||restoreMatch[2]||'default');
  const list=Array.isArray(workspaces)?workspaces:[];
  const found=list.find(w=>w.name===requestedName)||(requestedName==='default'?list[0]:null);
  if(found&&Array.isArray(found.tabs)&&found.tabs.length){
   return {
    kind:'restore_workspace',
    name:found.name,
    urls:found.tabs.map(t=>t.url).filter(Boolean)
   };
  }
 }
 return null;
}

function recordEpisodicTask(episodes=[],{taskId='',goal='',status='observed',actions=[],artifacts=[],tabs=[],clipboardText=''}={}){
 const list=Array.isArray(episodes)?structuredClone(episodes):[];
 if(!goal)return list;
 const entry={
  task_id:String(taskId||'').slice(0,64),
  goal:String(goal).slice(0,300),
  status:String(status||'observed').slice(0,40),
  action_count:Array.isArray(actions)?actions.length:0,
  steps:(Array.isArray(actions)?actions:[]).slice(0,25).map(a=>({
   kind:String(a.kind||'').slice(0,40),
   target:String(a.args?.target||a.args?.url||a.args?.file_path||a.args?.tab_id||'').slice(0,160)
  })),
  ...(Array.isArray(artifacts)&&artifacts.length?{artifacts:artifacts.slice(0,8)}:{}),
  ...(Array.isArray(tabs)&&tabs.length?{tabs:tabs.slice(0,10).map(t=>({id:t.id,title:String(t.title||'').slice(0,120),url:String(t.url||'').slice(0,300)}))}:{}),
  ...(clipboardText?{clipboard_text:String(clipboardText).slice(0,400)}:{}),
  recorded_at:new Date().toISOString()
 };
 list.push(entry);
 return list.slice(-25);
}

function buildProceduralMemoryNote({frequentSites=[],recipes=[],episodes=[],workspaces=[],compact=false}={}){
 const parts=[];
 if(Array.isArray(frequentSites)&&frequentSites.length){
  const topSites=frequentSites.slice(0,compact?3:6).map(s=>`${s.title||s.domain} (${s.last_url||s.domain}, visited ${s.visit_count}x)`).join('; ');
  parts.push(`User's most frequently visited websites: ${topSites}.`);
 }
 if(Array.isArray(workspaces)&&workspaces.length&&!compact){
  const wsStr=workspaces.slice(0,5).map(w=>`"${w.name}" (${(w.tabs||[]).map(t=>t.url).join(', ')})`).join('; ');
  parts.push(`Saved multi-tab workspaces: ${wsStr}.`);
 }
 if(Array.isArray(episodes)&&episodes.length){
  const lastEp=episodes.at(-1);
  const stepStr=(lastEp.steps||[]).map(s=>`${s.kind}${s.target?`(${s.target})`:''}`).join(' -> ');
  const artStr=Array.isArray(lastEp.artifacts)&&lastEp.artifacts.length?` | Verified files: ${lastEp.artifacts.map(a=>a.path||a.filename).join(', ')}`:'';
  const clipStr=lastEp.clipboard_text?` | Copied clipboard data: "${lastEp.clipboard_text.slice(0,120)}"`:'';
  parts.push(`Latest completed multi-step task ("${lastEp.goal}"): ${stepStr||'completed'}${artStr}${clipStr}.`);
 }
 if(!compact&&Array.isArray(recipes)&&recipes.length){
  const topRecipes=recipes.slice(0,4).map(r=>`"${r.last_goal}" [${(r.steps||[]).map(s=>s.kind).join(' -> ')}, succeeded ${r.success_count}x]`).join('; ');
  parts.push(`Learned procedural workflows (reuse when asked for similar multi-step tasks): ${topRecipes}.`);
 }
 if(!parts.length)return '';
 return '\n\nEpisodic & Procedural Agent Memory (verified history of multi-step tasks, open tabs, clipboard transfers, disk artifacts, saved workspaces, and frequent websites):\n- '+parts.join('\n- ');
}

module.exports={
 normalizeGoalSignature,
 extractDomain,
 recordSiteVisit,
 resolveSiteShortcut,
 recordSuccessfulWorkflow,
 matchProceduralRecipe,
 adaptProceduralRecipe,
 normalizeWorkspaceName,
 saveTabWorkspace,
 resolveTabWorkspaceCommand,
 recordEpisodicTask,
 buildProceduralMemoryNote
};
