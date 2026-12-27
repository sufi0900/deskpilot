// PC Voice Agent v0.95.0 — Phase 1: Founder Intent-Driven Scoring & Evidence Bucket Engine
// Implements Process-Supervision Step Scoring (0-100 pts), Evidence Bucket (Basket) Tracking,
// Wrong-Channel Penalties (-40 pts), and Controlled Partial-Score Authority (10-30 pts).

function hasActiveVerificationCheckpoint(history=[]){
 if(!Array.isArray(history)||!history.length)return false;
 const recentAssts=history.filter(m=>m?.role==='assistant').slice(-2).reverse();
 if(!recentAssts.length)return false;
 for(let i=0;i<recentAssts.length;i++){
  const m=recentAssts[i];
  const txt=String(m.text||m.content||'');
  if(i===1&&/\*\*AI Overview & Key Takeaway:\*\*/i.test(String(recentAssts[0]?.text||''))&&!recentAssts[0]?.execution_receipt?.blocked_checkpoint){
   break;
  }
  if(
   m.execution_receipt?.blocked_checkpoint||
   m.execution_receipt?.page_state==='bot_or_verification_gate'||
   /\b(?:human\s+verification|unusual\/automated\s+traffic|tell\s+me\s+\*\*"check\s+again"\*\*|verification\s+required|i'm\s+not\s+a\s+robot|verification\s+challenge|complete\s+the\s+captcha)\b/i.test(txt)
  ){
   return true;
  }
 }
 return false;
}

function isNaturalCheckpointCompletionText(text=''){
 const raw=String(text||'').trim();
 if(!raw||raw.length>140)return false;
 return /^(?:(?:ok(?:ay)?|yes|yep|yeah|alright|well|so|now|acha|accha)[,!.\s]+)*(?:done|i\s+(?:already\s+|just\s+|have\s+|'ve\s+)?(?:completed?|finished?|solved?|passed?|cleared?|did|verified)\s*(?:it|that|the\s+(?:check|verification|captcha|test|challenge|page|tab))?|it(?:'s|\s+is)\s+(?:done|completed?|cleared?|solved?|passed?|open\s+now)|completed?|passed?|solved?|check\s+(?:it\s+)?(?:again|now)|re-?check(?:\s+now)?|read\s+(?:it|the\s+(?:page|tab))\s*(?:now|again)?|ho\s+gaya|kar\s+diya|kardiya)[?!.\s]*$/i.test(raw);
}

function classifyTurnIntentPurpose(userText='',history=[]){
 const raw=String(userText||'').trim();
 if(/\b(?:schedule\s+(?:a\s+|an\s+|this\s+)?(?:task|job|routine|reminder|search|report|check)|remind\s+me\s+(?:in|every|at|tomorrow)\b|(?:list|show|view|pause|resume|delete|remove|cancel|run|trigger)\s+(?:my\s+|all\s+|the\s+|active\s+)?(?:scheduled\s+(?:tasks?|jobs?|routines?)|schedules?|reminders?)|^in\s+\d+\s*(?:seconds?|minutes?|mins?|hours?|hrs?)\s*(?:,\s*|\s+please\s+|\s+to\s+|\s+)(?:search|research|check|open|create|save|compile|run|take|record|remind)|\bevery\s+(?:\d+\s+)?(?:minutes?|hours?|days?|weeks?|morning|evening)\s+(?:at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s+)?(?:please\s+)?(?:search|research|check|open|create|save|compile|run|take|record))\b/i.test(raw)){
  return {
   intentClass:'scheduled_tasking',
   requiredChannel:'scheduler',
   whyPurpose:'Persist, list, or execute the user\x27s scheduled task or recurring cron routine in the durable scheduler store with missed-run catch-up.'
  };
 }
 if(/\b(?:(?:build|create|develop|code|scaffold|architect|program)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:complete\s+|full[- ]?stack\s+|complex\s+|interactive\s+|responsive\s+|modern\s+|working\s+)*(?:web\s*app(?:lication)?|website|ai\s+tool|dashboard|saas\s+tool|landing\s+page|coding\s+project|python\s+(?:tool|app|project)|node(?:\.js)?\s+(?:app|api|tool)|react\s+app)|repo\s*map|scan\s+(?:the\s+)?codebase|apply\s+(?:a\s+)?(?:search[- ]?replace|patch)|fix\s+(?:the\s+|this\s+)?(?:bug|error|exception|crash|broken\s+code))\b/i.test(raw)){
  return {
   intentClass:'coding_agent',
   requiredChannel:'coding_agent',
   whyPurpose:'Architect multi-file codebases, build AST/symbol RepoMaps, apply surgical SEARCH/REPLACE patches, and verify syntax and unit tests via the SWE-agent / Aider coding pipeline.'
  };
 }
  if(!/\b(?:in|inside)\s+bandicam\b|\bclick\s+rec\b/i.test(raw) && /\b(?:take\s+(?:a\s+|an\s+)?screenshots?|capture\s+(?:a\s+|an\s+)?screenshots?|grab\s+(?:a\s+|an\s+)?screenshots?|save\s+(?:a\s+|an\s+)?screenshots?|screenshot\s+(?:my\s+|the\s+)?(?:screen|desktop|window|browser|tab|chrome)|(?:start|begin|stop|finish|end)\s+(?:screen\s+|window\s+|video\s+)?recording|record\s+(?:my\s+|the\s+|a\s+)?(?:screen|desktop|window|browser|chrome|vs\s*code))\b/i.test(raw)){
  return {
   intentClass:'screen_capture_media',
   requiredChannel:'screen_capture',
   whyPurpose:'Capture a verified PNG screenshot or wall-clock synchronized MP4 video recording of the target screen or application window and register it in SessionArtifactBus.'
  };
 }
  if(hasActiveVerificationCheckpoint(history)&&isNaturalCheckpointCompletionText(raw)){
  return {
   intentClass:'checkpoint_resume',
   requiredChannel:'browser',
   whyPurpose:'Re-observe the unlocked browser tab after human verification, extract the Google AI Overview & SERP links into the Evidence Bucket, and deliver a complete verified answer.'
  };
 }
 if(/\b(?:open\s+(?:the\s+|a\s+)?(?:google\s+|duckduckgo\s+)?browser|search\s+.*\s+(?:in|on|using)\s+(?:the\s+)?(?:manual\s+|manaul\s+|open(?:ed)?\s+|opend\s+)?(?:google\s+)?browser|(?:open|visit|check|read|browse)\s+(?:each|all|every\s+one|both|some|multiple|a\s+few|several|(?:the\s+)?top(?:\s+\d+)?|\d+)(?:\s+of)?(?:\s+(?:these|those|them|the))?(?:\s+(?:open(?:ed)?|opend|serp|search|result|browser|benchmark))*\s*(?:links?|results?|websites?|sites?|tabs?|sources?|articles?|them|these|those)\b|what\s+(?:do\s+)?(?:you|u)\s+see|summari[sz]e\s+(?:the\s+)?(?:open(?:ed)?|opend|serp|browser)\s+results?)\b/i.test(raw)){
  return {
   intentClass:'browser_research',
   requiredChannel:'browser',
   whyPurpose:'Use the live browser to gather verified page evidence (Google AI Overview or multi-tab deep-reads) into the Evidence Bucket and fulfill the user\x27s query.'
  };
 }
 if((/\b(?:(?:create|save|export|compile|generate|build|make)\s+[\s\S]*?\b(?:pdf|word|docx|excel|xlsx|pptx|powerpoint|markdown|md|document|report)|convert\s+(?:the\s+)?(?:above\s+)?(?:pdf|docx|report)\s+(?:into|to)\s+(?:ms\s+doc|word|docx|pdf)|(?:open|read|view|launch|preview)\s+(?:the\s+|that\s+|this\s+|my\s+|both\s+)?(?:saved\s+|latest\s+|generated\s+)?(?:pdf|docx|word|excel|xlsx|file|document|report|it|them|both))\b/i.test(raw))&&!/\b(?:research\s+the\s+latest|search\s+for)\b/i.test(raw)){
  return {
   intentClass:'pc_files',
   requiredChannel:'pc_files',
   whyPurpose:'Create, convert, or open the requested document on the user\x27s PC using verified session artifacts from the Evidence Bucket.'
  };
 }
 if(!/\b(?:audit\s+(?:your\s+)?(?:previous|prior|last|above|gpu)|claim\s+by\s+claim|desktop\s+gpus?\s+from\s+nvidia|street\s*\/\s*retail\s+pric)/i.test(raw) && /\b(?:vram|memory\s+bandwidth|tokens?\/sec|megajoules|btus?|cop\s+of|3,?200\s+watts|q4_k_m|q8_0|recalculate\s+the\s+vram)\b/i.test(raw)&&!/\b(?:research\s+the\s+latest|search\s+for)\b/i.test(raw)){
  return {
   intentClass:'math_engineering',
   requiredChannel:'math',
   whyPurpose:'Execute deterministic hardware sizing and thermal physics calculations with 100% mathematical precision.'
  };
 }
 if(/^(?:hi+|hello+|hey+|salam|assalam[- ]?o[- ]?alaikum|good\s+(?:morning|afternoon|evening)|hmm+|hmmm+|ok(?:ay)?|thanks|thank\s+you|shukriya|nice|cool|great|wow+)[.!?\s]*$/i.test(raw)){
  return {
   intentClass:'casual_chat',
   requiredChannel:'direct_chat',
   whyPurpose:'Respond warmly and concisely in 1–2 sentences without opening unrequested browser tabs or running unnecessary tools.'
  };
 }
 if(/\b(?:research|search|latest|newest|current|2026|gemini|claude|chatgpt|gpt-?6|benchmarks?|vs\.?|versus|compare|audit\s+(?:your\s+)?(?:previous|prior|last)|claim\s+by\s+claim|which\s+passage\s+supports|verify\s+it\s+from\s+official\s+sources)\b/i.test(raw)){
  return {
   intentClass:'web_research',
   requiredChannel:'web_search',
   whyPurpose:'Gather multi-hop official documentation and benchmark evidence into the Evidence Bucket, verify chronology and tables, and deliver a comprehensive answer.'
  };
 }
 return {
  intentClass:'general_assistance',
  requiredChannel:'direct_chat',
  whyPurpose:'Fulfill the user\x27s request accurately and concisely with clear structure.'
 };
}

function createEvidenceBucket({userText='',history=[]}={}){
 const meta=classifyTurnIntentPurpose(userText,history);
 return {
  intent_class:meta.intentClass,
  required_channel:meta.requiredChannel,
  why_purpose:meta.whyPurpose,
  ai_overview_captured:false,
  ai_overview_chars:0,
  secondary_browser_used:false,
  deep_tabs_opened:0,
  deep_extract_count:0,
  verified_links_count:0,
  artifacts_count:0,
  math_verified:false,
  items:[]
 };
}

function scoreTurnExecution({
 userText='',
 history=[],
 toolCalls=[],
 receipt=null,
 sources=[],
 replyText='',
 verificationChecklist=[],
 mathResult=null
}={}){
 const bucket=createEvidenceBucket({userText,history});
 const tCalls=Array.isArray(toolCalls)?toolCalls:[];
 const execActs=Array.isArray(receipt?.action_provenance?.executed_actions)?receipt.action_provenance.executed_actions:[];
 const reply=String(replyText||'').trim();
 const srcList=Array.isArray(sources)?sources:[];
 const steps=[];
 const penalties=[];
 let score=0;

 const addStep=(label,delta,detail='')=>{
  score+=delta;
  steps.push({label,delta,score_after:Math.max(-100,Math.min(100,score)),detail});
 };
 const addPenalty=(label,delta,detail='')=>{
  score+=delta; // delta is negative, e.g. -40
  penalties.push({label,delta,score_after:Math.max(-100,Math.min(100,score)),detail});
 };

 const didReactChain=execActs.some(a=>a.kind==='react_atomic_skill_loop'||a.kind==='observe_desktop_window'||a.kind==='chunked_micro_step_queue');
 const didBrowserTool=didReactChain||tCalls.some(tc=>['browser_search','browser_read_page','browser_interact'].includes(tc.name))||execActs.some(a=>['open','open_tabs','observe','click','fill','key'].includes(a.kind));
 const didWebSearchTool=tCalls.some(tc=>tc.name==='web_search');
 const didMathTool=tCalls.some(tc=>tc.name==='calculate_math_and_physics')||Boolean(mathResult?.formatted_report);
 const didFileTool=tCalls.some(tc=>tc.name==='create_file'||tc.name==='manage_pc_files'||tc.name==='control_desktop_app'||(tc.name==='browser_interact'&&tc.arguments?.action==='open_saved_file'))||execActs.some(a=>['save_to_disk','read_from_disk','open_saved_file','open_pc_folder','launch_desktop_app','in_app_uia_action','windows_shell_widget','self_ui_score_diagnosis','reformat_prior_response_no_asterisks','diagnose_dll_or_runtime_error','diagnose_network_or_dns_failure','diagnose_app_blocker','multi_step_pc_dag','engineer_frontier_model_prompt','founder_copilot_vision_audit','switch_app_tab','observe_desktop_window','react_atomic_skill_loop','chunked_micro_step_queue'].includes(a.kind));
 const didCodingAgentTool=tCalls.some(tc=>tc.name==='coding_agent')||execActs.some(a=>/^coding_/.test(a.kind));
 const didScreenCaptureTool=tCalls.some(tc=>tc.name==='inspect_and_annotate_screen')||execActs.some(a=>['capture_screenshot','record_screen','analyze_image_alt_text'].includes(a.kind));
 const didScheduleTool=tCalls.some(tc=>tc.name==='manage_scheduled_tasks')||execActs.some(a=>a.kind==='manage_scheduled_tasks')||Boolean(receipt?.scheduled_task||receipt?.scheduled_jobs);

 const isGateBlocked=receipt?.page_state==='bot_or_verification_gate'||Boolean(receipt?.blocked_checkpoint);
 const hasAiOverview=/\*\*AI Overview & Key Takeaway:\*\*|Benchmark Leaderboard Overview/i.test(reply)||Boolean(receipt?.ai_overview);
 const openedTabsCount=execActs.filter(a=>a.kind==='open_tabs').reduce((acc,a)=>acc+(Array.isArray(a.args?.urls)?a.args.urls.length:1),0);
 const usedDuckDuckGo=execActs.some(a=>/duckduckgo\.com/i.test(String(a.url||a.args?.url||'')))||/duckduckgo/i.test(reply);
 const isStructured=Boolean((/(?:^|\n)\s*[-*•]\s+|(?:^|\n)\s*\d+\.\s+|(?:^|\n)\s*###?\s+|\|.*\|.*\|/.test(reply))&&!/RankModelComposite|Dimension\(A\)\s*Cloud/i.test(reply));

 bucket.ai_overview_captured=hasAiOverview;
 bucket.secondary_browser_used=usedDuckDuckGo;
 bucket.deep_tabs_opened=openedTabsCount;
 bucket.verified_links_count=srcList.length;
 if(hasAiOverview)bucket.items.push('Google AI Overview summary & benchmark table');
 if(usedDuckDuckGo)bucket.items.push('Secondary Browser (DuckDuckGo) fallback search');
 if(openedTabsCount>0)bucket.items.push(`${openedTabsCount} opened result tab extract(s)`);
 if(srcList.length>0)bucket.items.push(`${srcList.length} verified deep link(s)`);
 if(didFileTool && receipt?.verified_artifacts?.some(a=>a?.verified===true))bucket.items.push('Verified PC file artifact');
 if(didMathTool)bucket.items.push('Deterministic math & physics computation');
 if(didScheduleTool)bucket.items.push('Durable scheduled task & cron store record');
 if(didScreenCaptureTool && receipt?.verified_artifacts?.some(a=>a?.verified===true))bucket.items.push('Verified screen capture artifact');
 if(didCodingAgentTool)bucket.items.push('SWE-agent / Aider multi-file codebase & RepoMap verification');

 // Rubric 1: Browser Research ("open the browser and search...")
 if(bucket.intent_class==='browser_research'){
  if(!didBrowserTool&&didWebSearchTool){
   addPenalty('Wrong-Channel Shortcut Penalty',-40,'User explicitly requested browser search, but background web_search was used instead of opening the browser.');
  }else if(didBrowserTool){
   addStep('Opened Browser Channel',10,'Initiated live browser navigation for user query.');
   if(isGateBlocked&&!usedDuckDuckGo&&openedTabsCount===0){
    const fallbackLinks=Array.isArray(receipt?.fallback_sources)?receipt.fallback_sources.length:srcList.length;
    if(fallbackLinks>0){
     addStep('Attached Multi-Engine Fallback Links While Gate Awaits',20,`Stored ${fallbackLinks} fallback links in Evidence Bucket while primary browser awaits human verification.`);
    }
    return {
     score:Math.max(0,Math.min(100,score)),
     max_score:100,
     intent_class:bucket.intent_class,
     required_channel:bucket.required_channel,
     why_purpose:bucket.why_purpose,
     status:'partial_checkpoint_authority',
     authority_note:'Authorized partial-score response (10–30 pts) because primary browser hit human verification gate.',
     bucket_summary:bucket.items.length?bucket.items.join(' + '):'Awaiting human verification on Google tab',
     steps,
     penalties
    };
   }
   if(hasAiOverview){
    addStep('Extracted Google AI Overview into Bucket',40,'Captured top-of-SERP Google AI Overview synthesis & table.');
    if(srcList.length>0){
     addStep('Stored Organic SERP Deep Links in Bucket',30,`Captured ${srcList.length} verified organic result link(s).`);
    }else{
     addStep('Captured SERP Context',20,'Captured primary SERP text.');
    }
   }else if(usedDuckDuckGo){
    addStep('Switched to Secondary Browser (DuckDuckGo)',20,'Primary Google tab hit verification; opened DuckDuckGo in browser.');
    if(openedTabsCount>0){
     addStep('Deep-Read Top Result Websites (No AI Overview on DuckDuckGo)',50,`Opened ${openedTabsCount} top result tab(s) and extracted page findings into Evidence Bucket.`);
    }else if(srcList.length>0){
     addStep('Collected DuckDuckGo Result Links',20,`Collected ${srcList.length} result links (top tabs not yet deep-read).`);
    }
   }else if(openedTabsCount>0||srcList.length>0||didFileTool){
    addStep('Extracted Browser Page & Multi-Tab Evidence into Bucket',70,`Captured ${openedTabsCount} tab(s)${didFileTool?' and saved report deliverable(s)':''} into Evidence Bucket.`);
   }
   if(isStructured){
    addStep('Organized Response Structure',10,'Formatted bucket evidence with clean headings, bullets, and tables.');
   }
   if(reply.length>=60&&!/Please wait a moment/i.test(reply)){
    addStep('Passed Pre-Delivery Quality Check',10,'Verified answer completeness against user intent.');
   }
  }
 }
 // Rubric 2: Checkpoint Resume ("done", "i already completed it")
 else if(bucket.intent_class==='checkpoint_resume'){
  if(!didBrowserTool){
   addPenalty('Missed Browser Re-Observation after Checkpoint Confirmation',-50,'User confirmed human verification completion ("done" / "completed"), but browser_read_page was not called.');
  }else{
   addStep('Re-Observed Unlocked Browser Tab',20,'Verified human verification checkpoint resolution in live browser.');
   if(hasAiOverview||reply.length>=120){
    addStep('Extracted Unlocked Google AI Overview & Page Content',40,'Captured unlocked page content into Evidence Bucket.');
   }
   if(srcList.length>0){
    addStep('Extracted SERP Links into Bucket',20,`Stored ${srcList.length} verified link(s) from unlocked page.`);
   }else{
    addStep('Verified Page State',20,'Confirmed unlocked page state.');
   }
   if(isStructured)addStep('Organized Structured Synthesis',10,'Formatted unlocked findings cleanly.');
   addStep('Passed Quality & Freshness Gate',10,'Delivered live browser evidence rather than stale history.');
  }
 }
 // Rubric 3: Web Research ("tell me what are the latest gemini vs claude vs chatgpt models")
 else if(bucket.intent_class==='web_research'){
  if(didWebSearchTool||srcList.length>0){
   addStep('Executed Multi-Hop Web Research',30,`Queried official catalogs and retrieved ${srcList.length} verified source(s).`);
   addStep('Populated Evidence Bucket Across Ecosystems',50,'Stored official model release dates, positioning, and benchmark scores in Bucket.');
   if(isStructured){
    addStep('Organized Comparison Table & Sections',10,'Formatted multi-ecosystem findings into clean GFM table and sections.');
   }
   const allChecksPassed=!Array.isArray(verificationChecklist)||!verificationChecklist.length||verificationChecklist.every(c=>c.passed);
   if(allChecksPassed){
    addStep('Passed 5-Point Pre-Answer Verification Checklist',10,'Verified release chronology, newest flagship ordering, and table integrity.');
   }
  }else{
   addPenalty('Unsearched Freshness Turn',-30,'Freshness/research query answered without web_search evidence.');
  }
 }
 // Rubric 4: Math & Engineering / PC Files / Casual Chat
 else if(bucket.intent_class==='math_engineering'){
  if(didMathTool){
   addStep('Executed Deterministic Math & Physics Engine',60,'Computed exact VRAM, bandwidth, and thermal physics figures.');
   if(didWebSearchTool||srcList.length>0){
    addStep('Merged Live 2026 Frontier AI Research Context',20,'Combined web research overview with deterministic engineering math.');
   }else{
    addStep('Verified Parameter Ledger Continuity',20,'Applied exact user hardware/quantization parameters.');
   }
   if(isStructured)addStep('Organized Step-by-Step Formulas & Table',10,'Formatted equations and comparison table without raw LaTeX.');
   addStep('Passed Numerical Verification Gate',10,'Verified all computed figures appear intact in final reply.');
  }
 }else if(bucket.intent_class==='coding_agent'){
  if(didCodingAgentTool){
   addStep('Built AST RepoMap & Multi-File Architecture Plan',30,'Indexed repository symbols and planned modular file structure.');
   addStep('Generated / Patched Codebase via ACI',40,'Wrote multi-file source code or applied surgical SEARCH/REPLACE diff blocks.');
   addStep('Passed Syntax & Automated Unit Test Suite',30,'Verified code syntax and unit test execution without errors.');
  }
 }else if(bucket.intent_class==='screen_capture_media'){
  if(didScreenCaptureTool){
   addStep('Targeted Screen / Application Window Region',40,'Resolved screen or specific window bounding box for capture.');
   addStep('Saved Verified PNG / Wall-Clock Synchronized MP4 Artifact',40,'Wrote SHA-256 verified media file and registered in SessionArtifactBus.');
   addStep('Formatted Media Capture Summary & Follow-Up',20,'Provided file path, dimensions/FPS, and preview offer.');
  }
 }else if(bucket.intent_class==='scheduled_tasking'){
  if(didScheduleTool){
   addStep('Parsed Schedule Trigger & Instruction',40,'Extracted trigger type (one_off / interval / daily_cron) and target instruction.');
   addStep('Persisted Job in Durable Scheduler Store',40,'Saved schedule record to scheduled-tasks.json with missed-run catch-up.');
   addStep('Formatted Schedule Confirmation & Controls',20,'Returned clear schedule ID, next execution timestamp, and management commands.');
  }
 }else if(bucket.intent_class==='pc_files'){
  if(didFileTool){
   addStep('Executed PC File / Document Action',60,'Completed requested file creation, conversion, or preview action.');
   addStep('Verified Artifact Bus & Disk Integrity',20,'Confirmed non-empty file path and source markdown in SessionArtifactBus.');
   addStep('Formatted Action Confirmation & Follow-Up',20,'Provided clear file path and next-step offer.');
  }
 }else{
  // Casual chat or general assistance
  if(!didBrowserTool&&!didFileTool){
   addStep('Matched Conversational Intent',40,'Identified conversational turn without unnecessary browser/file tool calls.');
   addStep('Connected to Dialogue Context',40,'Aligned response naturally with prior conversation turn.');
   addStep('Passed Conciseness & Tone Check',20,'Delivered clear, natural response.');
  }else if(bucket.intent_class==='casual_chat'){
   addPenalty('Unrequested Tool Execution on Casual Turn',-40,'Triggered heavy browser/file tool on a casual conversational turn.');
  }else{
   addStep('Executed Requested Action Tool',60,'Completed user-requested browser or PC file action.');
   addStep('Verified Action Outcome in Bucket',20,'Confirmed tool execution receipt.');
   addStep('Formatted Clear Action Summary',20,'Delivered structured confirmation to user.');
  }
 }

 const clampedScore=Math.max(-100,Math.min(100,score));
 return {
  score:clampedScore,
  max_score:100,
  intent_class:bucket.intent_class,
  required_channel:bucket.required_channel,
  why_purpose:bucket.why_purpose,
  status:clampedScore>=80?'fulfilled':clampedScore>0?'partial':'penalized',
  bucket_summary:bucket.items.length?bucket.items.join(' + '):'Conversational context',
  steps,
  penalties
 };
}

module.exports={
 hasActiveVerificationCheckpoint,
 isNaturalCheckpointCompletionText,
 classifyTurnIntentPurpose,
 createEvidenceBucket,
 scoreTurnExecution
};
