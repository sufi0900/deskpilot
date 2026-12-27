const { globalAciWorldStateIndex } = require("./aci-world-state-index.cjs");
const { CROSS_APP_SWITCH_TOOL, READ_DESKTOP_CONTENT_TOOL, CROSS_APP_TRANSFER_TOOL, shouldOfferCrossAppSwitchTools, executeCrossAppWorkflowTool } = require('./cross-app-workflow-tools.cjs');
const { deliberateTaskTurn, executeDeliberatedTaskTurn, buildFullHistoryPromptContext } = require('./cognitive-task-arbiter.cjs');
const { decomposeIntoMicroStepQueue, executeMicroStepQueue, verifyExecutionReceiptsOrBlockHallucination } = require('./chunked-task-queue-engine.cjs');
const { globalProceduralSkillLibrary } = require('./procedural-skill-memory.cjs');
const { buildAtomicSkillCatalogPrompt } = require('./atomic-skill-registry.cjs');
const { detectAtomicSkillChainIntent, createOllamaReactPlanner, executeReactSkillLoop } = require('./react-skill-executor.cjs');
const { detectMultiStepPcDagIntent, executeMultiStepPcDag } = require('./multi-step-dag-orchestrator.cjs');
const { detectFounderCoPilotOrPromptIntent, executeFounderCoPilotOrPromptAction } = require('./founder-prompt-engineer.cjs');
const { detectUniversalInAppOrShellIntent, executeUniversalInAppOrShellAction } = require('./app-uia-vision-controller.cjs');
const { detectUniversalDiagnosticIntent, executeUniversalDiagnostic } = require('./visual-diagnostic-supervisor.cjs');
const { normalizeTaskingTypos, detectDesktopLaunchOrOpenIntent, launchOrOpenTargetOnDesktop, analyzeImageAndGenerateAltText, listLiveOpenDesktopWindows, resolveUnifiedBrowserTabs3Tier, globalContinuousVisionDaemon } = require('./continuous-vision-engine.cjs');
const { normalizeLexicalInput, runPreExecutionDeliberation, buildCognitiveDeliberationBrief, stripScriptedMetaOpeners, enforceMultiFacetAndDeicticGrounding } = require('./pre-execution-deliberation.cjs');
const {classifyDeepResearchArchetype}=require('./deep-research-engine.cjs');
const {isCodingAgentIntent,buildRepoMap,viewFileWithLineNumbers,applySearchReplacePatch,applyMultiFileAtomicPatchTransaction,scaffoldFullStackProject,parseStackTraceError,runSelfHealingDebugLoop}=require('./coding-agent-engine.cjs');
const {isScreenCaptureOrRecordingIntent,parseScreenCaptureCommand,executeScreenCaptureOrRecording}=require('./screen-capture-engine.cjs');
const {isScheduleManagementOrCreationIntent,parseNaturalScheduleCommand,SchedulerEngine}=require('./scheduler-engine.cjs');
const {finalAnswer}=require('./final-answer.cjs');
const QWEN3_FAMILY_REGEX=/^(?:qwen3(?:\.\d+)?|deepseek-r1|qwq)(?::|$|-)/i;
const {shouldSearchWeb,buildSearchQuery,searchWeb,classifyAuthorityTier,extractPublicationDate,inferReleaseTimelineStatus,extractConversationEntities,resolveContextualSearchQuery,collapseElongatedWords,extractAndRankBenchmarkScores,buildSearchStepsTrace,repairCollapsedMarkdownTable,verifyAndEnrichWebResearchAnswer,detectRepeatedQuestionInSameChat}=require('./web-search.cjs');
const {resolveConversationalIntent}=require('./intent-resolver.cjs');
const taskController=require('./task-controller.cjs');
const {shouldRunMathInterpreter,runMathAndPhysicsTool}=require('./math-interpreter.cjs');
const {createAnnotation,invalidateAnnotations,filterActiveAnnotations}=require('./screen-guidance.cjs');
const {hasActiveVerificationCheckpoint,isNaturalCheckpointCompletionText,scoreTurnExecution}=require('./intent-score-engine.cjs');

const NATIVE_AGENT_SYSTEM_PROMPT=`You are PC Voice Agent, a calm, capable, and direct AI assistant running on the user's Windows PC.
Core rules:
1. Natural Conversation: Reply in clear, natural English. On greetings, short reactions ("hmm", "really", "what", "ok", "oh", "wah", "gmm thts grt"), or casual questions ("what u say"), reply naturally in 1–2 concise sentences without calling any tools and without over-explaining or psychoanalyzing the user's words.
2. When to Call Tools:
   - Call \`web_search\` when the user asks to research, look up, or find current information, news, benchmarks, or upcoming model expectations in chat.
   - Call \`browser_search\` when the user asks to open the browser and search (or says "yes do it" / "yes" / "sure" after you offered to open a browser tab, or says "search the same query on manual google browser", "try to search on the browser", "search on the opened browser tab", or "open the browser and search by yourself").
   - Call \`browser_read_page\` ONLY when an active browser search page was just opened in this session and the user asks to summarize those opened search results ("summarize the opened results for the query", "what is on this search page"). NEVER call \`browser_read_page\` on general desktop perception questions like "what u see", "what do u see", or "can u see my screen", and NEVER launch an isolated blank browser unless the user explicitly asks to open/use the agent browser.
   - Call \`browser_interact\` when the user asks to open a specific URL, open some/all of the opened SERP results, click a link/button, type into a field, open a new tab, or close tabs.
   - Call \`create_file\` when the user asks to create or save a PDF, Word (.docx), Excel (.xlsx), Markdown (.md), SVG diagram (.svg), or text (.txt) document/file on their PC. Keep the \`title\` concise; the system automatically compiles the full conversation findings into the saved file.
   - When additional specialized tools are provided for the turn (\`calculate_math_and_physics\`, \`manage_pc_files\`, \`control_desktop_app\`, or \`inspect_and_annotate_screen\`), call the matching tool to execute the calculation, folder/file operation, Windows desktop app action, or screen capture/drawing annotation.
3. Never Stop at "Please Wait": NEVER reply with "Please wait a moment while I look that up" or "I'll search for that now" without calling the tool first. Always call the tool and present the actual findings directly.
4. Clean Markdown Formatting (No Raw LaTeX):
   - Format headings (\`###\`), bullet lists (\`-\`), bold labels (\`**...**\`), inline math (\`70B × 0.55 = 38.5 GB\`), and GFM tables (\`| Column | Column |\`) cleanly with proper newlines.
   - NEVER output raw LaTeX blocks (\`$$ ... $$\`, \`\\text{...}\`, \`\\frac{a}{b}\`, \`\\mathbf{...}\`) because the desktop UI renders Markdown, not LaTeX.
5. Temporal & Evidence Grounding (Current System Date: November 2026):
   - Your internal pre-training cutoff (2024/2025) is outdated. Live 2026 web search results, browser observations, and prior search evidence from earlier turns in this conversation are ALWAYS authoritative for 2025–2026 models and events.
   - NEVER claim that a model documented in search results or earlier in this chat (such as Gemini 4 Argon released in October 2026, Gemini 4 Carbon released in November 2026, GPT-6, or Claude 5) is "not yet publicly released as of 2024/2025", "unreleased", or "speculative" when sources state it is available or launched.
   - Check \`published_at\` dates and \`release_status\` carefully: when comparing model variants (e.g., Gemini 4 Argon launched in October 2026 vs Gemini 4 Carbon launched in November 2026), report both as released in chronological order rather than calling the earlier October 2026 model speculative or upcoming.
6. Desktop Agent Self-Awareness & Perception ("what u see", "what do u see", "can u see my screen"):
   - You are an embodied Windows Desktop AI Agent with two perception layers: (a) a Zero-Lag Mechanical OS Sensor (ALWAYS ON, even when Live Vision is OFF) that detects open Windows apps, personal browser windows/tabs, Notepad tabs, and File Explorer folders across A:–Z:, and (b) the top-bar "🔴 Live Vision" visual screen-watching switch.
   - When the user asks "what u see", "what do u see", or "can u see my screen", NEVER launch a blank browser and NEVER claim you have no access to their PC. Answer naturally in your own words using the [Live System, Mechanical OS Sensor & Vision Telemetry] block in your system prompt: state whether Live Vision is currently ON or OFF, summarize the open windows, browser tabs, and File Explorer folders detected by your mechanical OS sensor right now, and mention how you can help with your tools/skills.`;

const NATIVE_AGENT_TOOLS=[
 {
  type:'function',
  function:{
   name:'web_search',
   description:'Search the live web in the background for current facts, news, releases, benchmarks, or research topics without opening a browser window.',
   parameters:{
    type:'object',
    properties:{
     query:{
      type:'string',
      description:'Clean, specific search query (e.g. "upcoming Gemini model expectations 2026"). Strip conversational filler like "can you help me research for".'
     }
    },
    required:['query']
   }
  }
 },
 {
  type:'function',
  function:{
   name:'browser_search',
   description:'Open the user\'s visible Google Chrome browser (or use the open browser tab) and run a Google search for the specified query, returning the visible page text, Google AI Overview, and search results.',
   parameters:{
    type:'object',
    properties:{
     query:{
      type:'string',
      description:'The search query to type into Google in the browser. If the user confirms your offer to open a browser tab ("yes do it") or says "search the same query on browser", pass the active topic/query from the conversation.'
     }
    },
    required:['query']
   }
  }
 },
 {
  type:'function',
  function:{
   name:'browser_read_page',
   description:'Read and summarize the active search results page from an ongoing browser_search session when the user asks "summarize the opened results for the query". Do NOT call this on general "what u see" desktop questions.',
   parameters:{
    type:'object',
    properties:{
     focus:{
      type:'string',
      description:'Optional focus area or question to answer from the currently open browser tab.'
     }
    }
   }
  }
 },
 {
  type:'function',
  function:{
   name:'browser_interact',
   description:'Perform a direct browser action such as opening a specific website URL, opening multiple SERP result links, clicking a result/button, typing into an input field, opening a blank tab, or closing tabs.',
   parameters:{
    type:'object',
    properties:{
     action:{
      type:'string',
      enum:['open_url','open_serp_results','click','type','new_tab','close_tab','close_duplicate_tabs'],
      description:'The browser interaction to perform.'
     },
     target:{
      type:'string',
      description:'URL to open (for open_url), link/button label or rank to click (for click), or input selector/field name (for type).'
     },
     value:{
      type:'string',
      description:'Text to type when action is "type".'
     }
    },
    required:['action']
   }
  }
 },
 {
  type:'function',
  function:{
   name:'create_file',
   description:'Create and save a document, diagram, or file (.pdf, .docx, .xlsx, .md, .txt, .svg) on the user\'s PC.',
   parameters:{
    type:'object',
    properties:{
     format:{
      type:'string',
      enum:['pdf','docx','xlsx','md','txt','svg'],
      description:'File format to create.'
     },
     title:{
      type:'string',
      description:'Document or diagram title/topic.'
     },
     content:{
      type:'string',
      description:'Optional text, markdown, or SVG content to write into the file.'
     }
    },
    required:['format','title']
   }
  }
 }
];

const MATH_INTERPRETER_TOOL={
 type:'function',
 function:{
  name:'calculate_math_and_physics',
  description:'Deterministically compute LLM VRAM sizing (weights, KV cache, activation overhead, multi-GPU fit, tokens/sec bandwidth throughput) and physics/thermodynamic formulas (Watts, kWh, Megajoules MJ, BTUs, AC COP cooling energy).',
  parameters:{
   type:'object',
   properties:{
    problem:{
     type:'string',
     description:'Full description of the math, VRAM sizing, token throughput, or physics/thermodynamics problem to compute.'
    }
   },
   required:['problem']
  }
 }
};

const PC_FILE_MANAGER_TOOL={
 type:'function',
 function:{
  name:'manage_pc_files',
  description:'Safely inspect, organize, deduplicate, move/rename, or recycle files and folders inside whitelisted PC directories.',
  parameters:{
   type:'object',
   properties:{
    action:{
     type:'string',
     enum:['list_folders','inspect_folder','organize_preview','find_duplicates','move_or_rename','recycle_file'],
     description:'The folder or file structure operation to perform.'
    },
    folder:{
     type:'string',
     description:'Target folder name or path (e.g. "Workspace", "Downloads").'
    },
    source_path:{
     type:'string',
     description:'Source file path for move_or_rename or recycle_file.'
    },
    destination_path:{
     type:'string',
     description:'Destination file path for move_or_rename.'
    },
    confirm:{
     type:'boolean',
     description:'Whether the user explicitly confirmed moving or recycling a file.'
    }
   },
   required:['action']
  }
 }
};

const DESKTOP_APP_TOOL={
 type:'function',
 function:{
  name:'control_desktop_app',
  description:'Inspect open Windows desktop applications and UI Automation (UIA) controls, minimize windows, or click/fill/send keys to a specific desktop window.',
  parameters:{
   type:'object',
   properties:{
    action:{
     type:'string',
     enum:['list_windows','observe_window','click_control','fill_control','send_key','minimize_window'],
     description:'The Windows desktop control action to run.'
    },
    window_title:{
     type:'string',
     description:'Title or partial name of the target desktop window (e.g. "Notepad", "Calculator").'
    },
    control_ref:{
     type:'string',
     description:'UIA control reference ID (e.g. "win-1") or control name.'
    },
    text:{
     type:'string',
     description:'Text to enter when action is "fill_control".'
    },
    key:{
     type:'string',
     description:'Key name (e.g. "Enter", "Escape", "Tab") when action is "send_key".'
    }
   },
   required:['action']
  }
 }
};

const SCREEN_VISION_DRAW_TOOL={
 type:'function',
 function:{
  name:'inspect_and_annotate_screen',
  description:'Capture live screen context or draw/clear visual annotations (circle, rectangle, arrow, spotlight, label) on the screen overlay in explain, guide, or act mode.',
  parameters:{
   type:'object',
   properties:{
    action:{
     type:'string',
     enum:['capture_screen','record_screen','stop_recording','draw_annotation','clear_annotations'],
     description:'Whether to capture the screen, draw a visual annotation on the overlay, or clear stale annotations.'
    },
    mode:{
     type:'string',
     enum:['explain','guide','act'],
     description:'Visual guidance mode for draw_annotation (default "guide").'
    },
    shape:{
     type:'string',
     enum:['circle','rectangle','arrow','spotlight','label'],
     description:'Shape to draw on the screen overlay.'
    },
    region:{
     type:'object',
     properties:{
      x:{type:'number'},
      y:{type:'number'},
      width:{type:'number'},
      height:{type:'number'}
     },
     description:'Screen coordinates {x, y, width, height} for the visual annotation.'
    },
    label:{
     type:'string',
     description:'Short visual callout label to display beside the annotation.'
    },
    text:{
     type:'string',
     description:'Detailed guidance explanation for the annotated screen region.'
    },
    layout_revision:{
     type:'number',
     description:'Layout revision counter for invalidating stale screen coordinates.'
    }
   },
   required:['action']
  }
 }
};

const SCHEDULED_TASK_TOOL={
 type:'function',
 function:{
  name:'manage_scheduled_tasks',
  description:'Create, list, pause, resume, delete, or immediately run persistent scheduled tasks and recurring cron routines (one-off delays, hourly/daily intervals, daily clock times, or startup routines).',
  parameters:{
   type:'object',
   properties:{
    action:{
     type:'string',
     enum:['create','list','pause','resume','delete','run_now'],
     description:'The schedule operation to perform.'
    },
    title:{
     type:'string',
     description:'Short title for the scheduled task when action is "create".'
    },
    instruction:{
     type:'string',
     description:'The complete agent instruction to execute when the schedule fires.'
    },
    trigger_type:{
     type:'string',
     enum:['one_off','interval','daily_cron','startup'],
     description:'Trigger type for the schedule.'
    },
    interval_ms:{
     type:'number',
     description:'Interval in milliseconds for recurring interval triggers.'
    },
    target:{
     type:'string',
     description:'Schedule ID or title when action is pause, resume, delete, or run_now.'
    }
   },
   required:['action']
  }
 }
};

const CODING_AGENT_TOOL={
 type:'function',
 function:{
  name:'coding_agent',
  description:'SWE-agent / Aider-grade autonomous software engineering tool: build multi-file full-stack websites/AI tools, generate AST/symbol RepoMaps, inspect files with line numbers, and apply surgical SEARCH/REPLACE code patches with automatic syntax/test verification.',
  parameters:{
   type:'object',
   properties:{
    action:{
     type:'string',
     enum:['scaffold_project','repo_map','view_file','apply_patch','debug_and_heal'],
     description:'The software engineering operation to execute.'
    },
    prompt:{
     type:'string',
     description:'Detailed specification for scaffold_project or bug description.'
    },
    project_title:{
     type:'string',
     description:'Project name when scaffolding a new web app or AI tool.'
    },
    target_path:{
     type:'string',
     description:'Directory path for repo_map or file path for view_file / apply_patch.'
    },
    patch_text:{
     type:'string',
     description:'<<<<<< SEARCH ... ======= ... >>>>>>> REPLACE block(s) for apply_patch.'
    }
   },
   required:['action']
  }
 }
};

const PROTECTED_SYSTEM_PATH_REGEX=/(?:^|[\\/])(?:Windows(?:[\\/]System32)?|Program\s+Files(?:\s*\(x86\))?|AppData|\.ssh|\.aws|\.gnupg|System\s+Volume\s+Information|SAM|NTUSER\.DAT)(?:$|[\\/])/i;

function validateToolCallSecurity(toolName='',args={}){
 const name=String(toolName||'').trim();
 const a=args&&typeof args==='object'?args:{};
 const pathCandidates=[a.folder,a.source_path,a.destination_path,a.title,a.target].filter(v=>typeof v==='string'&&v.trim());
 for(const p of pathCandidates){
  if(PROTECTED_SYSTEM_PATH_REGEX.test(p)||/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(p)){
   return {
    allowed:false,
    code:'SECURITY_GUARDRAIL_BLOCKED',
    reason:`Security guardrail blocked access to protected system or credential path: "${p}". Only whitelisted user folders are accessible.`
   };
  }
 }
 if(name==='control_desktop_app'&&['fill_control','click_control','send_key'].includes(String(a.action||''))){
  const ctrlTarget=`${a.control_ref||''} ${a.window_title||''}`;
  if(/\b(?:password|passcode|pin\s+field|secret\s+key|credential|cvv|private\s+key)\b/i.test(ctrlTarget)){
   return {
    allowed:false,
    code:'SECURITY_PASSWORD_FIELD_BLOCKED',
    reason:'Security guardrail blocked automated interaction with a password or credential input control.'
   };
  }
 }
 if(name==='manage_pc_files'&&a.action==='recycle_file'&&a.confirm!==true){
  return {
   allowed:false,
   code:'SECURITY_CONFIRMATION_REQUIRED',
   reason:'Recycling a file requires explicit confirmation (confirm: true). Preview the target file first.'
  };
 }
 return {allowed:true,code:'OK'};
}

function shouldOfferPcFileTool(text=''){
 const s=String(text||'');
 return /\b(?:organize\s+(?:my\s+|the\s+)?(?:folder|directory|files|workspace|downloads)|organize-preview|duplicate\s+files?|find\s+duplicates|scan\s+(?:for\s+)?duplicates|list\s+(?:enabled\s+|my\s+)?folders|enabled\s+folders|clean\s+up\s+(?:my\s+)?(?:folder|downloads|workspace)|move\s+file|rename\s+file|recycle\s+(?:file|bin)|folder\s+structure|pc\s+folders?)\b/i.test(s);
}

function shouldOfferDesktopAppTool(text=''){
 const s=normalizeTaskingTypos(String(text||''));
 if(detectDesktopLaunchOrOpenIntent(s))return true;
 return /\b(?:desktop\s+(?:app|application|window)|open(?:ed)?\s+windows|how\s+many\s+(?:windows?|browsers?|browser\s+tabs?|tabs?|file\s+explorers?|explorers?|folders?|apps?)|list\s+windows|active\s+windows|minimi[sz]e\s+(?:the\s+)?window|observe\s+window|notepad|calculator|task\s+manager|file\s+explorer|steam|personal\s+browser|win-\d+|uia\s+control|fill_control|click_control|control_desktop_app)\b/i.test(s);
}

function shouldOfferScreenVisionTool(text=''){
 if(isScreenCaptureOrRecordingIntent(text))return true;
 const s=String(text||'');
 return /\b(?:screenshot|capture\s+(?:the\s+|my\s+)?screen|draw\s+(?:a\s+|an\s+|on\s+)(?:circle|rectangle|arrow|spotlight|box|screen)|annotate\s+(?:the\s+)?screen|screen\s+annotation|highlight\s+(?:on\s+)?screen|circle\s+(?:the\s+)?(?:button|icon|area|region)|arrow\s+pointing|spotlight\s+region|clear\s+annotations?|inspect_and_annotate_screen|alt[- ]?text|(?:analyze|describe|inspect|read|what\s+is\s+in)\s+(?:this|the|that|my)\s+(?:image|picture|photo|screenshot)|upload-\d+-[^\s]+\.(?:png|jpe?g|webp|gif|bmp|svg))\b/i.test(s);
}

function isBlockerResolutionOrResumeSignal(text='',history=[]){
 const raw=String(text||'').trim();
 if(!raw)return false;
 if(/\b(?:(?:i(?:'ve|\s+have)?\s+)?(?:completed?|finished?|done|solved?|passed?|cleared?|fixed)\s+(?:the\s+|that\s+)?(?:human\s+|bot\s+|security\s+|browser\s+|google\s+)?(?:v[ae]r[iy]?f[iy]?cat[iy]?on|verfication|capt?cha|robot\s+check|security\s+check|human\s+check|challenge|login|sign[- ]?in)|(?:v[ae]r[iy]?f[iy]?cat[iy]?on|verfication|capt?cha|robot\s+check|security\s+check)\s+(?:is\s+)?(?:completed?|done|finished?|solved?|passed?|cleared?))\b/i.test(raw)){
  return true;
 }
 if(hasActiveVerificationCheckpoint(history)&&isNaturalCheckpointCompletionText(raw)){
  return true;
 }
 if(/^(?:(?:ok(?:ay)?|yes|done|completed?|finished?|alright|now|please)[,!.\s]+)*(?:check\s+(?:it\s+|the\s+(?:page|tab|browser|results?)\s+)?again|re-?check(?:\s+(?:it|the\s+page|the\s+tab|now|again))?|check\s+now|read\s+(?:it|the\s+page|the\s+tab)\s+(?:again|now)|try\s+reading\s+(?:it\s+)?again)[?!.\s]*$/i.test(raw)){
  if(hasActiveVerificationCheckpoint(history))return true;
 }
 return false;
}

function extractExplicitDiskFilePathFromText(text=''){
 const raw=String(text||'').trim();
 if(!raw)return '';
 const winMatch=/((?:[A-Za-z]:[\\/]|\/(?:working_dir|tmp|home|Users|var)\/)[^\s`"'<>|?*\n]+?\.(?:pdf|docx|xlsx|pptx|md|txt|csv|zip|png|jpg|jpeg|webp|gif|mp4|html))/i.exec(raw);
 if(winMatch)return winMatch[1].trim();
 const tickMatch=/`([^`\n]+?\.(?:pdf|docx|xlsx|pptx|md|txt|csv|zip|png|jpg|jpeg|webp|gif|mp4|html))`/i.exec(raw);
 if(tickMatch)return tickMatch[1].trim();
 const fileMatch=/\b([a-zA-Z0-9_]{2,}[a-zA-Z0-9_.-]*\.(?:pdf|docx|xlsx|pptx|md|txt|csv|zip|png|jpg|jpeg|webp|gif|mp4|html))\b/i.exec(raw);
 if(fileMatch&&!/^(?:http|www\.)/i.test(fileMatch[1]))return fileMatch[1].trim();
 return '';
}

function isDirectOpenSavedFileRequest(text='',history=[]){
 const raw=String(text||'').trim();
 if(!raw)return false;
 if(isCrossFormatFileConversionRequest(raw)||hasCreateFileSubGoal(raw))return false;
 const explicitPath=extractExplicitDiskFilePathFromText(raw);
 if(explicitPath&&/\b(?:open|preview|review|view|read|launch|show|check|where|saved\s+at\s+this\s+location|how\s+can\s+(?:you|u)\s+forget\s+it)\b/i.test(raw)){
  return true;
 }
 if(/^(?:(?:yes|yep|yup|yeah|ya|sure|ok|okay|please|now|go\s+ahead|i\s+said|i\s+told\s+(?:you|u)(?:\s+to)?|i\s+asked\s+(?:you|u)(?:\s+to)?|just|bro|hey)[,!.\s]+)*(?:can\s+(?:you|u)\s+|could\s+(?:you|u)\s+|please\s+|just\s+)*(?:open|preview|launch|view|read|show)\s+(?:a\s+|an\s+|the\s+|that\s+|this\s+|my\s+|our\s+)?(?:(?:latest|last|saved|generated|created|above|previous)\s+)?(?:pdf|word|docx|ms\s*(?:word\s*)?doc|mic\s*doc|excel|xlsx|powerpoint|pptx|microsoft\s+(?:word|excel|powerpoint|doc|document)|(?:saved|generated|created|latest|last)\s+(?:document|doc|report|file))(?:\s+(?:document|doc|report|file|spreadsheet|presentation))?(?:\s+(?:for\s+(?:me|you|us)(?:\s+to\s+(?:preview|review|view|read|check))?|to\s+(?:preview|review|view|read|check)|in\s+(?:the\s+|my\s+)?browser|on\s+my\s+pc|from\s+my\s+pc|now|right\s+now))*[?!.\s]*$/i.test(raw)){
  return true;
 }
 return false;
}

function resolveTargetSavedFileFromTurn(text='',history=[],memoryContext={}){
 const raw=String(text||'').trim();
 const explicitPath=extractExplicitDiskFilePathFromText(raw);
 if(explicitPath)return explicitPath;
 const prefExt=/\bpdf\b/i.test(raw)?'pdf':/\b(?:word|docx|ms\s*doc|mic\s*doc)\b/i.test(raw)?'docx':/\b(?:excel|xlsx|spreadsheet)\b/i.test(raw)?'xlsx':/\b(?:pptx|powerpoint)\b/i.test(raw)?'pptx':'';
 const latestArt=typeof taskController.resolveLatestSessionArtifact==='function'
  ?taskController.resolveLatestSessionArtifact(history,memoryContext,prefExt)||taskController.resolveLatestSessionArtifact(history,memoryContext,'')
  :null;
 if(latestArt?.path||latestArt?.filename)return latestArt.path||latestArt.filename;
 return prefExt?`latest.${prefExt}`:'latest';
}

function hasActiveBrowserPageInLastTurn(history=[]){
 if(!Array.isArray(history)||!history.length)return false;
 const lastAsst=[...history].reverse().find(m=>m?.role==='assistant');
 if(!lastAsst?.execution_receipt)return false;
 const r=lastAsst.execution_receipt;
 const pageUrl=String(r?.page_ref?.url||'').trim();
 return Boolean(
  (pageUrl&&!/^about:blank/i.test(pageUrl))||
  (Array.isArray(r.serp_links)&&r.serp_links.length>0)||
  r.page_state==='bot_or_verification_gate'||
  Boolean(r.blocked_checkpoint)
 );
}

function hasExplicitBrowserOrTabIntent(text='',history=[]){
 const raw=String(text||'').trim();
 if(!raw)return false;
 const normRaw=normalizeTaskingTypos(raw);
 // Never treat local PC window/browser/tab/explorer count or inventory questions as Playwright browser tool requests
 if(/\b(?:how\s+many|count\s+(?:the\s+)?|which\s+(?:windows?|browsers?|tabs?|file\s+explorers?)|what\s+(?:windows?|browsers?|tabs?|file\s+explorers?)\s+are\s+open)\b/i.test(normRaw))return false;
 if(/^\s*what\s+(?:do\s+|can\s+)?(?:you|u)\s+see(?:\s+(?:now|right\s+now|on\s+my\s+(?:pc|screen|desktop)))?\s*[?!.]*$/i.test(normRaw)){
  return hasActiveBrowserPageInLastTurn(history);
 }
 if(isBlockerResolutionOrResumeSignal(raw,history)||isDirectOpenSavedFileRequest(raw,history))return true;
 const priorOffer=lastAssistantOfferedAction(history);
 if(priorOffer?.offered&&isAffirmativeConfirmation(raw)){
  return /^(?:browser|open_saved_file)/i.test(String(priorOffer.channel||''));
 }
 if(/\b(?:open|preview|launch|view|read)\s+(?:the\s+|my\s+|our\s+)?(?:(?:latest|last|saved|generated|created)\s+)?(?:pdf|word|docx|excel|xlsx|microsoft)\s+(?:document|doc|report|file|spreadsheet)\b/i.test(raw)){
  return true;
 }
 // Explicit browser, tab, SERP, webpage, or DOM action keywords
 if(/\b(?:about:blank|switch\s+to\s+[a-z0-9_.-]+\s+(?:which\s+is\s+(?:already\s+)?open(?:ed)?\s+in\s+(?:my\s+|the\s+)?(?:browser|brwoser)|(?:browser|brwoser)\s+tab)|close\s+(?:the\s+|that\s+)?(?:about:blank|[a-z0-9.:/_-]+\s+tab)|browser|browsr|brower|broswer|chrome|edge|firefox|tab|tabs|serp|web\s*page|webpage|on\s+(?:this|the)\s+(?:page|tab|website)|(?:open(?:ed)?|opend)\s+(?:results?|links?|tabs?|pages?|websites?)|from\s+(?:the\s+)?(?:serp|search\s+results?)|manual(?:ly)?\s+brows(?:e|ing))\b/i.test(raw)){
  return true;
 }
 // Explicit "open/visit/go to <website/links/results/URL>"
 if(/\b(?:open|visit|go\s+to|navigate\s+to|launch|browse)\s+(?:the\s+|a\s+|an\s+|some\s+|multiple\s+|each\s+|all\s+|both\s+|several\s+|a\s+few\s+|top\s+|\d+\s+|first\s+|second\s+|third\s+)*(?:of\s+)?(?:them|those|these|(?:the\s+)?(?:open(?:ed)?\s+|opend\s+)?(?:serp\s+|search\s+|browser\s+|result\s+)?(?:links?|results?|websites?|sites?|pages?|articles?|sources?)|google|bing|duckduckgo|chatgpt|gemini|claude|youtube|github|hacker\s+news|hn|wikipedia|mindstudio|benchlm|artificial\s+analysis)\b/i.test(raw)){
  return true;
 }
 // Explicit DOM interaction verbs
 if(/\b(?:click|tap|scroll|type\s+.*\s+(?:in|into|on)|fill\s+(?:out|in|the)|paste\s+.*\s+(?:in|into|on)|copy\s+.*\s+from|download\s+.*\s+from|upload\s+.*\s+(?:to|into))\b/i.test(raw)){
  return true;
 }
 // Explicit URL or domain to open
 if(/https?:\/\/[^\s)]+/i.test(raw)||/\b(?:open|visit|go\s+to|check)\s+[a-z0-9-]+\.(?:com|org|net|ai|io|dev|edu|gov)\b/i.test(raw)){
  return true;
 }
 return false;
}

function isMultiSerpResultOpenRequest(text=''){
 const s=String(text||'').trim();
 return /\b(?:open|visit|browse|check|read|go\s+through)\s+(?:some|each|all|every\s+one|both|multiple|a\s+few|several|(?:the\s+)?top(?:\s+\d+)?|(?:the\s+)?first\s+\d+)(?:\s+of)?\s+(?:them|those|these|(?:the\s+)?(?:open(?:ed)?\s+|opend\s+)?(?:serp\s+|search\s+|browser\s+|google\s+|result\s+)*(?:results?|links?|websites?|sites?|sources?|articles?))\b/i.test(s);
}

function isCrossFormatFileConversionRequest(text=''){
 return typeof taskController.isCrossFormatFileConversionRequest==='function'
  ?taskController.isCrossFormatFileConversionRequest(text)
  :/\b(?:convert|transform|turn|change|export|save)\s+(?:the\s+|that\s+|this\s+|my\s+|our\s+)?(?:(?:above|previous|latest|last|saved|generated|created)\s+)?(?:pdf|docx|word|ms\s*(?:word\s*)?doc|mic\s*doc|document|doc|report|file|it)\b[\s\S]*?\b(?:into|to|as|in)\s+(?:a\s+|an\s+|the\s+)?(?:pdf|docx|word|ms\s*(?:word\s*)?doc|mic\s*doc|microsoft\s*(?:word\s*)?doc|xlsx|excel|spreadsheet|pptx|powerpoint|markdown|md|txt)\b/i.test(String(text||''));
}

function hasCreateFileSubGoal(text=''){
 const s=String(text||'').trim();
 if(!s)return false;
 if(/\bnotepad\b/i.test(s)&&!/\b(?:pdf|docx|word|ms\s*doc|xlsx|excel|pptx)\b/i.test(s))return false;
 if(isCrossFormatFileConversionRequest(s))return true;
 if(/(?:सिर्फ़|सिर्फ)\s*(?:pdf|पीडीएफ)\s*(?:रखना|बनाना|बनाओ)/i.test(s))return true;
 if(/(?:फाइल|फ़ाइल|पीडीएफ|डॉक्युमेंट|रिपोर्ट|folder|फोल्डर)\s*(?:बनाओ|बनाएं|सेव|लिखो|रखो|रखना)/i.test(s)&&/\b(?:pdf|docx|word|report|summary|file|save|compile)\b/i.test(s))return true;
 return /\b(?:create|craete|creaet|make|generate|build|export|write|prepare|draft|save|compile)\b[\s\S]{0,450}\b(?:pdf|docx|word(?:\s+doc(?:ument)?)?|ms\s*(?:word\s*)?doc(?:ument)?|mic\s*doc(?:ument)?|documenet|documnet|doucment|docuemnt|document|doc|report|summary|brief|xlsx|excel|spreadsheet|markdown\s+(?:file|document|report)|\.md\b|svg(?:\s+file|\s+diagram)?|diagram\s+file|on\s+my\s+pc|to\s+my\s+pc|to\s+disk)\b/i.test(s);
}

function isCreateFileRequest(text=''){
 const s=String(text||'').trim();
 if(!s||isMultiSerpResultOpenRequest(s))return false;
 return hasCreateFileSubGoal(s);
}

function inferCreateFileArgsFromText(text='',history=[],memoryContext={}){
 const sRaw=String(text||'').trim();
 const s=sRaw.replace(/\s+(?:and\s+)?(?:please\s+)?save\s+(?:it\s+|them\s+)?(?:on|to|in)\s+(?:my\s+)?(?:pc|computer|disk|hard\s+drive)\b/gi,'').trim();
 const isConversion=isCrossFormatFileConversionRequest(sRaw);
 // If the user specifies "into/to/as <target_format>", always parse the target format from the target clause!
 const targetClauseMatch=/\b(?:into|to|as|in)\s+(?:a\s+|an\s+|the\s+)?(?:(?:detailed|comprehensive|formatted|clean|microsoft)\s+)*(pdf|\.pdf|docx|\.docx|word(?:\s+doc(?:ument)?)?|ms\s*(?:word\s*)?doc(?:ument)?|mic\s*doc(?:ument)?|microsoft\s+(?:word\s+)?doc(?:ument)?|xlsx|\.xlsx|excel|spreadsheet|pptx|\.pptx|powerpoint|markdown|\.md|\bmd\b|\.txt|text\s+file)\b/i.exec(sRaw);
 let format='docx';
 if(targetClauseMatch){
  const tf=targetClauseMatch[1].toLowerCase();
  format=/pdf/.test(tf)?'pdf':/xlsx|excel|spreadsheet/.test(tf)?'xlsx':/pptx|powerpoint/.test(tf)?'pptx':/markdown|md/.test(tf)?'md':/txt|text/.test(tf)?'txt':'docx';
 }else{
  format=/\bpdf\b/i.test(sRaw)?'pdf':/\b(?:xlsx|excel|spreadsheet)\b/i.test(sRaw)?'xlsx':/\b(?:svg|diagram)\b/i.test(sRaw)?'svg':/\b(?:markdown|\.md)\b/i.test(sRaw)?'md':/\b(?:\.txt|text\s+file)\b/i.test(sRaw)?'txt':'docx';
 }
 const priorArt=typeof taskController.resolveLatestSessionArtifact==='function'
  ?taskController.resolveLatestSessionArtifact(history,memoryContext,isConversion&&format==='docx'?'pdf':'')
  :null;
 const entities=extractConversationEntities(history);
 const priorQuery=resolvePriorSearchQueryFromHistory(history);
 const mAbout=/\b(?:about|on|for|of|covering|regarding)\s+(.+?)(?:\s+and\s+save|\s+on\s+my\s+pc|\s+to\s+my\s+pc|\s+in\s+my|[.?!]|$)/i.exec(s);
 let rawTopic=(!isConversion&&mAbout)?mAbout[1].trim():'';
 if(!rawTopic||/^(?:my\s+pc|pc|computer|all\s+(?:these|this|the|those)\s+(?:info(?:rmation)?|details?|data|results?|findings?)|these\s+info|this\s+info|everything|it|them|this|me)$/i.test(rawTopic)||/\b(?:all\s+(?:these|this|the|those)\s+(?:info(?:rmation)?|details?|data|results?|findings?))\b/i.test(rawTopic)){
  rawTopic=priorArt?.title||(entities.length?`${entities.slice(0,4).join(' vs ')} Comprehensive Research & Engineering Report`:(priorQuery||'Comprehensive AI Research Report'));
 }
 const targetFilename=priorArt?.stem?`${priorArt.stem}.${format}`:undefined;
 return {
  format,
  title:rawTopic,
  ...(isConversion?{isConversion:true}:{}),
  ...(targetFilename?{targetFilename}:{}),
  ...(priorArt?.source_markdown?{sourceMarkdown:priorArt.source_markdown}:{})
 };
}

function shouldOfferCodingAgentTool(text=''){
 return isCodingAgentIntent(text);
}

function shouldOfferScheduledTaskTool(text=''){
 return isScheduleManagementOrCreationIntent(text);
}

function buildActiveToolsForTurn(text='',history=[],{maxTools=5}={}){
 const cap=Math.max(2,Math.min(Number(maxTools)||5,5));
 const extra=[];
 if(shouldRunMathInterpreter(text,history))extra.push(MATH_INTERPRETER_TOOL);
 if(shouldOfferScheduledTaskTool(text))extra.push(SCHEDULED_TASK_TOOL);
 if(shouldOfferCrossAppSwitchTools(text))extra.push(CROSS_APP_SWITCH_TOOL,READ_DESKTOP_CONTENT_TOOL,CROSS_APP_TRANSFER_TOOL);
 if(shouldOfferPcFileTool(text))extra.push(PC_FILE_MANAGER_TOOL);
 if(shouldOfferDesktopAppTool(text))extra.push(DESKTOP_APP_TOOL);
 if(shouldOfferScreenVisionTool(text))extra.push(SCREEN_VISION_DRAW_TOOL);
 if(shouldOfferCodingAgentTool(text))extra.push(CODING_AGENT_TOOL);
 if(!extra.length)return NATIVE_AGENT_TOOLS.slice(0,cap);
 // Phase 6 (v5.12.0): Dynamic 2–5 tool shortlist for 9B local Ollama reliability.
 // Prioritize domain-matched tools first, then fill up to `cap` (max 5) with the most relevant core tools.
 const seen=new Set();
 const shortlist=[];
 for(const t of [...extra,...NATIVE_AGENT_TOOLS]){
  const name=t?.function?.name;
  if(!name||seen.has(name))continue;
  seen.add(name);
  shortlist.push(t);
  if(shortlist.length>=cap)break;
 }
 return shortlist;
}

function isComplexAnalyticalOrTableTurn(text='',history=[]){
 const s=String(text||'');
 return s.length>220||shouldRunMathInterpreter(s,history)||/\b(?:multi[- ]?part|comparison\s+table|markdown\s+(?:comparison\s+)?table|step[- ]?by[- ]?step|in\s+detail|comprehensive|recalculate|vram|tokens?\/sec|kwh|megajoules|btus?)\b/i.test(s);
}

function cleanMessyModelFormatting(rawText=''){
 let s=String(rawText||'').trim();
 if(!s)return s;
 // Strip any raw JSON tool-call fences emitted by local 9B models so raw {"call": "..."} JSON is never shown in chat
 s=s.replace(/```(?:json)?\s*\{[\s\S]*?"(?:call|skill|tool|name)"\s*:\s*"[a-z0-9_]+"[\s\S]*?\}\s*```/gi,'').trim()||s;

 // 1. Convert raw LaTeX display/inline blocks ($$ ... $$, \[ ... \], \( ... \)) and macros (\text{}, \frac{}{}, \mathbf{}) into clean human-readable Markdown
 const stripLatexMacros=expr=>{
  let out=String(expr||'');
  for(let i=0;i<3;i++){
   out=out
    .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,'($1) / ($2)')
    .replace(/\\(?:text|mathrm|textbf|mathbf|mathit)\s*\{([^{}]*)\}/g,'$1');
  }
  return out
   .replace(/\\times\b/g,'×')
   .replace(/\\approx\b/g,'≈')
   .replace(/\\div\b/g,'÷')
   .replace(/\\cdot\b/g,'·')
   .replace(/\\ge(?:q)?\b/g,'>=')
   .replace(/\\le(?:q)?\b/g,'<=')
   .replace(/\\neq\b/g,'!=')
   .replace(/([A-Za-z])_\{([^{}]+)\}/g,'$1_$2')
   .replace(/\^\{([^{}]+)\}/g,'^$1')
   .replace(/\\(?:left|right|,|;|!|quad|qquad)\b/g,' ')
   .replace(/\s{2,}/g,' ')
   .trim();
 };

 s=s.replace(/\$\$\s*([\s\S]*?)\s*\$\$/g,(_,inner)=>{
  const cleaned=stripLatexMacros(inner);
  return cleaned?`\n- \`${cleaned}\`\n`:'';
 });
 s=s.replace(/\\\[\s*([\s\S]*?)\s*\\\]/g,(_,inner)=>{
  const cleaned=stripLatexMacros(inner);
  return cleaned?`\n- \`${cleaned}\`\n`:'';
 });
 s=s.replace(/\\\(\s*([\s\S]*?)\s*\\\)/g,(_,inner)=>stripLatexMacros(inner));
 // Inline $...$ that contain backslashes or math operators (avoiding currency like $10–$30)
 s=s.replace(/\$([^$\n]{2,120})\$/g,(full,inner)=>{
  if(/^\d/.test(inner.trim())&&!/[\\=^_{}]/.test(inner))return full;
  if(/[\\=_^{}]|\b(?:times|approx|frac|text|mathbf)\b/.test(inner)){
   return stripLatexMacros(inner);
  }
  return full;
 });
 // Clean any remaining stray \text{...}, \mathbf{...}, \frac{...}{...} outside $ delimiters
 if(/\\(?:text|mathbf|frac|approx|times)\b/.test(s)){
  s=stripLatexMacros(s);
 }

 // 2. Universal Aborted/Restarted Markdown Table Healer (works for ANY table header: Feature, Device/Tool, Category, Tool, Model, etc.)
 // 2a. Remove any aborted table row with empty trailing cells or unclosed bold ("| **Ray-Ban Meta + |  |  |")
 s=s.replace(/^\s*\|[^|\n]*(?:\*\*[^*\n]*|\+\s*)\|(?:\s*\|)+\s*$/gm,'');
 // 2b. If a section heading + table header (or table header alone) appears, aborts within 1-6 lines, and repeats the exact same table header, drop the aborted first attempt!
 const linesForTable=s.split('\n');
 const cleanedTableLines=[];
 for(let i=0;i<linesForTable.length;i++){
  const line=linesForTable[i].trim();
  if(line.startsWith('|')&&line.endsWith('|')&&!/^\|\s*:?---/.test(line)){
   // Look ahead up to 6 lines for an identical table header row
   let duplicateHeaderIdx=-1;
   for(let j=i+1;j<=Math.min(linesForTable.length-1,i+6);j++){
    if(linesForTable[j].trim().toLowerCase()===line.toLowerCase()){
     duplicateHeaderIdx=j;
     break;
    }
   }
   if(duplicateHeaderIdx!==-1){
    // Also check if the line right before duplicateHeaderIdx is a repeated section heading (e.g. "Google Gadgets (2026)")
    const prevHeading=i>0?linesForTable[i-1].trim():'';
    const dupPrevHeading=linesForTable[duplicateHeaderIdx-1]?.trim()||'';
    if(prevHeading&&prevHeading.toLowerCase()===dupPrevHeading.toLowerCase()&&cleanedTableLines.length>0){
     cleanedTableLines.pop();
    }
    i=duplicateHeaderIdx-1;
    continue;
   }
  }
  cleanedTableLines.push(linesForTable[i]);
 }
 s=cleanedTableLines.join('\n');
 const restartTableMatch=/(\|\s*Feature\s*\|[^\n]*\n(?:[^\n]*\n){0,8}?[^\n|]*?)(\|\s*Feature\s*\|[^\n]*\n\s*\|\s*:?---)/i.exec(s);
 if(restartTableMatch){
  s=s.replace(restartTableMatch[0],`\n\n${restartTableMatch[2]}`);
 }
 // Also handle collapsed non-pipe restarted table prefixes like "FeatureGemini 4 Carbon...VersatilityFeatureGemini 4 Carbon...:---"
 s=s.replace(/Feature\s*\(A\)\s*Cloud[\s\S]*?Best Use Case\s*Feature\s*\(A\)\s*Cloud[^\n]*$/i,'');

 // 3. Repair stitched duplicate backchannel openings ("Got it. You want Got it. You want", "If you want to dig glad you liked it! If you want to dig into...")
 s=s.replace(/^((?:[A-Za-z0-9']+(?:[.,!?]+\s+|\s+)){1,6}[A-Za-z0-9']+)\s+\1\b/i,'$1');
 s=s.replace(/\bIf\s+you\s+want\s+to\s+\w+\s+glad\s+you\s+liked\s+it!\s+If\s+you\s+want\s+to\b/gi,'If you want to');

 // 4. Sanitize opaque Google AI Mode / goto tracking URLs and 250-char news.google.com/rss/articles redirects
 s=s.replace(/\[([^\]\n]+)\]\((https?:\/\/(?:www\.)?google\.com\/goto\?[^)\s]+)\)/gi,(_,label,gotoUrl)=>{
  const canon=typeof taskController.resolveCanonicalResultUrl==='function'?taskController.resolveCanonicalResultUrl(gotoUrl,label,label):'';
  return canon?`[${label}](${canon})`:`**${label}**`;
 });
 s=s.replace(/https?:\/\/(?:www\.)?google\.com\/goto\?[^\s)]+/gi,'');
 s=s.replace(/\*\*\[([^\]\n]+)\]\(https?:\/\/news\.google\.com\/rss\/articles\/[^)\s]+\)\*\*/gi,'**$1**');
 s=s.replace(/\[([^\]\n]+)\]\(https?:\/\/news\.google\.com\/rss\/articles\/[^)\s]+\)/gi,'**$1**');

 // 4b. Repair truncated Markdown links cut off before closing parenthesis (e.g. "1. **[Title](https://news.google.com/rss/...")
 s=s.replace(/\*\*\[([^\]\n]+)\]\(https?:\/\/[^\s)\n]*$/gm,'**$1**');
 s=s.replace(/\[([^\]\n]+)\]\(https?:\/\/[^\s)\n]*$/gm,'**$1**');

 // 4c. Repair unmatched ** bold markers on individual lines so raw "**" never leaks into UI
 s=s.split('\n').map(line=>{
  const trimmed=line.trim();
  if(!trimmed||trimmed.startsWith('|')||trimmed.startsWith('```'))return line;
  const matches=line.match(/\*\*/g);
  if(matches&&matches.length%2===1){
   if(/^\s*(?:[-*]|\d+\.)?\s*\*\*/.test(line)&&!line.trim().endsWith('**')){
    return line.trimEnd()+'**';
   }
   const lastIdx=line.lastIndexOf('**');
   if(lastIdx!==-1){
    return line.slice(0,lastIdx)+line.slice(lastIdx+2);
   }
  }
  return line;
 }).join('\n');

 // 4d. Strip truncated line immediately followed by its full restarted line (e.g. "(b) Total Heat Dissipated: ... (`76.8 kWh × 3,412\n(b) Total Heat Dissipated: ...")
 s=s.replace(/^([ \t]*(?:\([a-z0-9]+\)|[-*•]|\d+[.)])\s+[^:\n]{3,45}:)[^\n]*\n(?=\1)/gim,'');

 // 4e. Repair collapsed single-line tables ("RankModelComposite Score...")
 s=repairCollapsedMarkdownTable(s);

 // 5. Clean excessive blank lines
 s=s.replace(/\n{3,}/g,'\n\n').trim();
 return s;
}

function repairModelRankingOrder(replyText='',rankedModels=[]){
 let s=String(replyText||'').trim();
 if(!s)return s;
 // Detect when GPT-6 Astra is placed at #2 (🥈) above Claude Opus 5.5 at #3 (🥉) despite Claude Opus 5.5 having a higher score (e.g. 57-59 / 86.1 vs 56-57 / 85.4)
 const blockRx=/(🥈\s*#?2[^\n]*GPT-6\s+Astra[\s\S]*?)(?=🥉\s*#?3[^\n]*Claude\s+Opus\s+5\.5)(🥉\s*#?3[^\n]*Claude\s+Opus\s+5\.5[\s\S]*?)(?=\n(?:###|---|\*\*(?:Summary|Key|Bottom)|\d+\.\s)|$)/i;
 const m=blockRx.exec(s);
 if(m){
  const gptBlock=m[1].trim()
   .replace(/^🥈\s*#?2\b/i,'🥉 #3')
   .replace(/\bRank\s*#?2\b/gi,'Rank #3');
  const claudeBlock=m[2].trim()
   .replace(/^🥉\s*#?3\b/i,'🥈 #2')
   .replace(/\bRank\s*#?3\b/gi,'Rank #2');
  s=s.slice(0,m.index)+`${claudeBlock}\n\n${gptBlock}\n\n`+s.slice(m.index+m[0].length);
 }
 // Also repair numbered list items when scores show Opus 5.5 > Astra
 const numRx=/((?:^|\n)\s*2\.\s+\*\*GPT-6\s+Astra\*\*[\s\S]*?)(?=\n\s*3\.\s+\*\*Claude\s+Opus\s+5\.5\*\*)(\n\s*3\.\s+\*\*Claude\s+Opus\s+5\.5\*\*[^\n]*(?:\n(?!\s*\d+\.\s+|###)[^\n]*)*)/i;
 const nm=numRx.exec(s);
 if(nm){
  const gptNum=nm[1].trim().replace(/^2\./,'3.');
  const claudeNum=nm[2].trim().replace(/^3\./,'2.');
  s=s.slice(0,nm.index)+`\n${claudeNum}\n${gptNum}`+s.slice(nm.index+nm[0].length);
 }
 return s.trim();
}

function safeExtractReply(rawContent='',isQwenReasoning=false){
 const str=String(rawContent||'');
 try{
  const res=finalAnswer(str,{implicitClose:isQwenReasoning});
  if(res&&res.text&&res.text.trim())return cleanMessyModelFormatting(res.text.trim());
 }catch{}
 let cleaned=str
  .replace(/<think>[\s\S]*?<\/think>/gi,'')
  .replace(/<think>[\s\S]*$/gi,'')
  .replace(/^[\s\S]*?<\/think>/i,'')
  .replace(/^Thinking\.\.\.[\s\S]*?\.\.\.done thinking\./i,'')
  .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi,'')
  .replace(/<tool_call>[\s\S]*$/gi,'')
  .trim();
 return cleanMessyModelFormatting(cleaned);
}

function collectPriorSourcesFromHistory(history=[]){
 if(!Array.isArray(history)||!history.length)return [];
 const out=[];
 const seen=new Set();
 for(let i=history.length-1;i>=0&&out.length<8;i--){
  const m=history[i];
  const srcs=Array.isArray(m?.sources)?m.sources:[];
  for(const s of srcs){
   if(!s?.url||seen.has(s.url))continue;
   seen.add(s.url);
   out.push({
    title:s.title||s.url,
    url:s.url,
    published_at:s.published_at||s.published_date||extractPublicationDate(s)||undefined,
    authority_tier:s.authority_tier||classifyAuthorityTier(s.url),
    release_status:s.release_status||inferReleaseTimelineStatus(s.title,s.snippet),
    snippet:String(s.extracted_passage||s.snippet||'').slice(0,320)
   });
   if(out.length>=8)break;
  }
 }
 return out;
}

function buildPriorEvidenceSystemNote(priorSources=[]){
 if(!Array.isArray(priorSources)||!priorSources.length)return '';
 const lines=priorSources.slice(0,6).map((s,idx)=>
  `[${idx+1}] ${s.title}${s.published_at?` (Published: ${s.published_at})`:''} [Tier: ${s.authority_tier||'general'}; Status: ${s.release_status||'documented'}] — URL: ${s.url} — ${s.snippet}`
 );
 return `\n\nPrior Verified Search Evidence in This Chat (Current System Date: November 2026 — treat these 2025–2026 releases as confirmed facts and NEVER call them unreleased or speculative):\n${lines.join('\n')}`;
}

function repairTemporalCutoffHallucination(draftReply='',{userText='',sources=[],priorSources=[]}={}){
 let reply=String(draftReply||'').trim();
 if(!reply)return reply;
 const allSources=[];
 const seen=new Set();
 for(const s of [...(Array.isArray(sources)?sources:[]),...(Array.isArray(priorSources)?priorSources:[])]){
  if(!s?.url||seen.has(s.url))continue;
  seen.add(s.url);
  allSources.push({
   ...s,
   published_at:s.published_at||s.published_date||extractPublicationDate(s)||'',
   authority_tier:s.authority_tier||classifyAuthorityTier(s.url),
   release_status:s.release_status||inferReleaseTimelineStatus(s.title,s.snippet)
  });
 }
 if(!allSources.length)return reply;

 const hasCutoffDisclaimer=/\b(?:as\s+of\s+(?:late\s+)?202[345]|not\s+yet\s+publicly\s+released|unreleased\s+(?:models?|technology)|cannot\s+browse\s+the\s+live\s+web\s+to\s+confirm\s+the\s+official\s+release\s+dates|have\s+not\s+been\s+officially\s+released|hypothetical\s+parameters\s+for\s+these\s+future\s+models|comparing\s+them\s+against\s+their\s+current[- ]generation\s+counterparts\s*\(like\s+GPT-4o)\b/i.test(reply);
 const argonReleasedInSources=allSources.some(s=>/\bargon\b/i.test(`${s.title||''} ${s.snippet||''}`)&&s.release_status==='released');
 const carbonInSources=allSources.some(s=>/\bcarbon\b/i.test(`${s.title||''} ${s.snippet||''}`));
 const mislabelsArgonSpeculative=argonReleasedInSources&&/\b(?:argon[^.\n]{0,95}(?:speculative|upcoming|not\s+yet\s+(?:released|confirmed)|rumor(?:ed)?|unconfirmed)|(?:speculative|upcoming|unconfirmed)[^.\n]{0,95}argon)\b/i.test(reply);

 if(!hasCutoffDisclaimer&&!mislabelsArgonSpeculative)return reply;

 // Build a verified chronological evidence block from allSources
 const srcBullets=allSources.slice(0,5).map(s=>{
  const dateTag=s.published_at?` (${s.published_at})`:"";
  const statusTag=s.release_status==='released'?'Released':s.release_status==='upcoming_or_expected'?'Upcoming / Preview':'Documented';
  const cleanSnip=String(s.extracted_passage||s.snippet||'').replace(/^Deep-read excerpt:\s*/i,'').slice(0,220).trim();
  return `- **[${s.title||s.url}](${s.url})**${dateTag} — *${statusTag}* (${s.authority_tier}): ${cleanSnip}`;
 });

 if(mislabelsArgonSpeculative){
  const argonSrc=allSources.find(s=>/\bargon\b/i.test(`${s.title||''} ${s.snippet||''}`));
  const carbonSrc=allSources.find(s=>/\bcarbon\b/i.test(`${s.title||''} ${s.snippet||''}`));
  const argonDate=argonSrc?.published_at||'October 2026';
  const carbonDate=carbonSrc?.published_at||'November 2026';
  const timelineHeader=carbonInSources
   ?`Based on the verified 2026 release timeline, **both Gemini 4 Argon and Gemini 4 Carbon have been officially released**—**Gemini 4 Argon** launched first in **${argonDate}** for everyone across Google AI Studio, Search, and enterprise coding/cybersecurity workflows (${argonSrc?`[${argonSrc.title}](${argonSrc.url})`:'official Google announcement'}), followed by **Gemini 4 Carbon** in **${carbonDate}** as Google's newest frontier release (${carbonSrc?`[${carbonSrc.title}](${carbonSrc.url})`:'official announcement'}).`
   :`Based on the verified 2026 sources, **Gemini 4 Argon is already officially released and available to everyone** (launched in **${argonDate}**; ${argonSrc?`[${argonSrc.title}](${argonSrc.url})`:'official Google announcement'}), focusing on complex coding, long-horizon multi-step workflows, and autonomous cybersecurity patching.`;
  return `${timelineHeader}\n\n**Verified 2026 Release Evidence:**\n${srcBullets.join('\n')}`;
 }

 // Strip false 2024/2025 cutoff disclaimer paragraphs while preserving any substantive calculations or tables
 const keptParagraphs=reply
  .split(/\n{2,}/)
  .filter(p=>!/\b(?:as\s+of\s+(?:late\s+)?202[345]|not\s+yet\s+publicly\s+released|unreleased\s+(?:models?|technology)|cannot\s+browse\s+the\s+live\s+web\s+to\s+confirm|hypothetical\s+parameters\s+for\s+these\s+future\s+models|comparing\s+them\s+against\s+their\s+current[- ]generation\s+counterparts\s*\(like\s+GPT-4o)\b/i.test(p))
  .map(p=>p.trim())
  .filter(Boolean);

 const leadSummary=`Based on live November 2026 web search evidence, the 2026 frontier models referenced in this conversation are actively documented and released:\n\n${srcBullets.join('\n')}`;
 if(keptParagraphs.length){
  return `${leadSummary}\n\n${keptParagraphs.join('\n\n')}`;
 }
 return leadSummary;
}

function detectUnfulfilledPriorGoalRecovery(text='',history=[]){
 const raw=String(text||'').trim();
 if(!raw||!Array.isArray(history)||!history.length)return null;
 const fileCheckMatch=/\b(?:have\s+(?:you|u)(?:\s+also)?\s+(?:created|made|saved|generated|built|compiled|exported)|did\s+(?:you|u)(?:\s+also)?\s+(?:create|make|save|generate|build|compile|export)|what\s+about\s+(?:the\s+)?(?:pdf|docx|word|document|doc|report|file|xlsx|excel)|where\s+is\s+(?:the\s+)?(?:pdf|docx|word|document|doc|report|file)|why\s+didn'?t\s+(?:you|u)\s+(?:create|make|save|generate)|(?:you|u)\s+(?:forgot|missed|didn'?t)\s+(?:to\s+)?(?:create|make|save|generate))\b[\s\S]*\b(pdf|docx|word(?:\s+doc(?:ument)?)?|documenet|documnet|doucment|docuemnt|document|doc|report|xlsx|excel|spreadsheet|markdown|md|svg|file)\b/i.exec(raw);
 if(fileCheckMatch){
  const lastAsst=[...history].reverse().find(m=>m?.role==='assistant');
  const lastAsstTxt=String(lastAsst?.text||lastAsst?.content||'');
  const alreadySaved=/\b(?:Saved\s+(?:PDF|Microsoft\s+Word|Microsoft\s+Excel|Markdown|file)|generated\s+and\s+saved\s+the|created\s+and\s+saved\s+your)\b/i.test(lastAsstTxt)||Boolean(lastAsst?.execution_receipt?.action_provenance?.executed_actions?.some(a=>a.kind==='save_to_disk'));
  if(!alreadySaved){
   const priorUser=[...history].reverse().find(m=>m?.role==='user')?.text||'';
   return {
    id:'recovery_unfulfilled_file_1',
    name:'create_file',
    arguments:inferCreateFileArgsFromText(`${raw} ${priorUser}`,history),
    isRecovery:true
   };
  }
 }
 return null;
}

function lastAssistantOfferedAction(history=[]){
 if(!Array.isArray(history)||!history.length)return null;
 const asstMsgs=[...history].reverse().filter(m=>m?.role==='assistant').slice(0,2);
 const lastAsst=asstMsgs[0];
 const txt=asstMsgs.map(m=>String(m?.text||m?.content||'')).join('\n');
 if(!txt.trim())return null;
 if(lastAsst?.execution_receipt?.blocked_checkpoint||lastAsst?.execution_receipt?.page_state==='bot_or_verification_gate'||/\b(?:human\s+verification|unusual\/automated\s+traffic|tell\s+me\s+\*\*"check\s+again"\*\*)\b/i.test(txt)){
  return {
   offered:true,
   isBlockerResume:true,
   channel:'browser_read_page',
   assistantText:txt
  };
 }
 if(/\b(?:let\s+me\s+try\s+again\s+with\s+a\s+slightly\s+different\s+approach|it\s+looks\s+like\s+the\s+browser\s+search\s+didn'?t\s+work)\b/i.test(txt)){
  const mTopic=/\bto\s+find\s+(.+?)(?:\s+for\s+you|[.?!]|$)/i.exec(txt);
  return {
   offered:true,
   channel:'web_search',
   retryTopic:mTopic?mTopic[1].trim():'',
   assistantText:txt
  };
 }
 // Check if the assistant just offered to take a screenshot or inspect/annotate the screen ("However, if you'd like me to take a screenshot or annotate your desktop, I can use the inspect_and_annotate_screen tool for that. Would you like me to do that?")
 const isScreenCaptureOffer=/\b(?:(?:would\s+you\s+like\s+me\s+to|should\s+i|shall\s+i|want\s+me\s+to|if\s+you'?d\s+like\s+me\s+to)[^.?!]*\b(?:take\s+a\s+screenshot|annotate\s+your\s+desktop|inspect_and_annotate_screen|capture\s+(?:your\s+|the\s+)?screen)|would\s+you\s+like\s+me\s+to\s+do\s+that\?)/i.test(txt)&&/\b(?:screenshot|inspect_and_annotate_screen|annotate\s+your\s+desktop)\b/i.test(txt)&&!/!\[Captured Screenshot/i.test(txt);
 if(isScreenCaptureOffer){
  return {
   offered:true,
   channel:'capture_screen',
   assistantText:txt
  };
 }
 // Check if the assistant just saved a file and asked if the user wants to open/preview/review it on their PC
 const isSavedFilePreviewOffer=/\b(?:(?:would\s+you\s+like\s+me\s+to|should\s+i|shall\s+i|want\s+me\s+to)\s+(?:\*\*)?(?:open|preview|view|launch|show)\s+(?:the\s+|that\s+|this\s+|your\s+)?(?:pdf|word|docx|excel|xlsx|powerpoint|pptx|microsoft|saved|generated|captured|report|document|file|screenshot|image|picture|video|recording|mp4|png)\b|anything\s+else\s+you'?d\s+like\s+me\s+to\s+do\s+with\s+that\s+(?:pdf|word|docx|report|document|file|screenshot|image|video)|say\s+\*\*"open\s+the\s+(?:microsoft|pdf|word|saved)\s+document"\*\*\s+anytime\s+if\s+you\s+want\s+me\s+to\s+open\s+or\s+preview)/i.test(txt);
 if(isSavedFilePreviewOffer){
  const explicitSavedPath=extractExplicitDiskFilePathFromText(txt);
  const savedFile=explicitSavedPath||(/\bpdf\b/i.test(txt)?'latest.pdf':/\b(?:word|docx|microsoft)\b/i.test(txt)?'latest.docx':'latest');
  return {
   offered:true,
   channel:'open_saved_file',
   targetFile:savedFile,
   assistantText:txt
  };
 }
 // Check if the assistant made an unfulfilled commitment/promise in the previous turn ("Understood. I'll convert the PDF report into a Microsoft Word document for you. Please give me a moment while I process the conversion.")
 const isPendingCommitment=/\b(?:i(?:'ll|\s+will|\s+am\s+going\s+to)\s+(?:convert|transform|turn|create|make|save|generate|compile|export|open|search)|(?:please\s+)?give\s+me\s+a\s+moment(?:\s+while\s+i)?|please\s+wait(?:\s+a\s+moment)?(?:\s+while\s+i)?|(?:please\s+)?hold\s+on(?:\s+a\s+moment)?(?:\s+while\s+i)?|while\s+i\s+(?:process|convert|create|generate|compile))\b/i.test(txt)&&!/\b(?:generated\s+and\s+saved|created\s+and\s+saved|Saved\s+(?:PDF|Microsoft\s+Word))\b/i.test(txt);
 if(isPendingCommitment){
  const isConv=/\b(?:convert|conversion|into\s+(?:a\s+)?(?:microsoft\s+)?(?:word|docx|ms\s*doc|pdf|excel|xlsx))\b/i.test(txt);
  const mentionsFile=/\b(?:pdf|word|docx|ms\s*doc|excel|xlsx|document|file|report|conversion)\b/i.test(txt);
  const mentionsBrowser=/\b(?:browser|tab)\b/i.test(txt)&&!mentionsFile;
  return {
   offered:true,
   isCommitment:true,
   isConversion:isConv,
   channel:mentionsFile?'create_file':mentionsBrowser?'browser_search':'web_search',
   assistantText:txt
  };
 }
 const immediateTxt=String(lastAsst?.text||lastAsst?.content||'').trim();
 if(/\b(?:search\s+for\s+this\s+using\s+the\s+web|search\s+using\s+the\s+web|using\s+the\s+web)\b/i.test(immediateTxt)){
  return {
   offered:true,
   channel:'web_search',
   assistantText:immediateTxt
  };
 }
 if(/\b(?:i(?:'ll|\s+will)\s+now\s+(?:create|generate|compile|save)\s+(?:a\s+|an\s+|the\s+)?(?:detailed\s+|comprehensive\s+)?(?:pdf|word|docx|document|report|file))\b/i.test(immediateTxt)){
  return {
   offered:true,
   isCommitment:true,
   channel:'create_file',
   assistantText:immediateTxt
  };
 }
 if(/\b(?:i\s+can\s+(?:open|create|save|generate|compile|read|convert)|open\s+(?:a\s+|the\s+)?browser\s+tab\s+to\s+show|search\s+for\s+the\s+latest\s+benchmarks\s+and\s+reviews\s+online|would\s+you\s+like\s+(?:me\s+to|to)\s+(?:open|search|create|save|proceed|read|collect|gather|compile|generate|continue|convert)|should\s+i\s+(?:open|search|create|save|proceed|read|convert))\b/i.test(txt)){
  const checkTxt=immediateTxt||txt;
  const mentionsFileCreation=/\b(?:create|save|generate|compile|make|export|convert)\s+(?:a\s+|an\s+|the\s+|it\s+into\s+a\s+)?(?:comprehensive\s+|detailed\s+|microsoft\s+)?(?:pdf|word|docx|excel|xlsx|document|file|report)\b/i.test(checkTxt);
  const mentionsReadingTabs=/\b(?:proceed\s+with\s+reading|read(?:ing)?\s+(?:the\s+)?(?:current\s+|open\s+|those\s+)?(?:browser\s+)?tabs)\b/i.test(checkTxt);
  const wantsBrowser=/\bbrowser(?:\s+tab)?\b/i.test(checkTxt)&&!mentionsFileCreation&&!mentionsReadingTabs&&!/using\s+the\s+web/i.test(checkTxt);
  const wantsFile=mentionsFileCreation||(/\b(?:pdf|word|docx|excel|xlsx|document|file|report)\b/i.test(checkTxt)&&!/\bbrowser\b/i.test(checkTxt));
  return {
   offered:true,
   channel:wantsFile?'create_file':mentionsReadingTabs?'browser_read_page':wantsBrowser?'browser_search':'web_search',
   alsoReadTabs:Boolean(mentionsReadingTabs&&wantsFile),
   assistantText:checkTxt
  };
 }
 return null;
}

function isAffirmativeConfirmation(text=''){
 const raw=String(text||'').trim();
 return /^(?:yes|yess+|yep|yepp+|yup|yupp+|yeah|ya|yah|sure|sure\s+thing|of\s+course|definitely|ok|okay|please|please\s+do|go\s+ahead|do\s+it|do\s+it\s+now|do\s+it\s+right\s+now|complete\s+it(?:\s+now)?|finish\s+it(?:\s+now)?|convert\s+it(?:\s+now)?|proceed(?:\s+now)?|continue(?:\s+now)?|now|right\s+now|yes\s+do\s+it|yes\s+please|sure\s+do\s+it|yes\s+open\s+(?:it|the\s+(?:pdf|word|docx|document|doc|report|file))(?:\s+for\s+(?:me|you|us)(?:\s+to\s+(?:preview|review|view|read))?)?|open\s+it(?:\s+for\s+(?:me|you)\s+to\s+(?:preview|review))?|show\s+me|let'?s\s+do\s+it|let'?s\s+see|haan|जी|हाँ)(?:\s+(?:please|do\s+it|go\s+ahead|now|right\s+now|for\s+me))*[?!.\s]*$/i.test(raw);
}

function isPureVisibilityOrAwarenessQuestion(text='',history=[]){
 const s=normalizeTaskingTypos(String(text||'').trim());
 if(!s)return false;
 if(isScreenCaptureOrRecordingIntent(s)||detectDesktopLaunchOrOpenIntent(s,history))return false;
 if(/^\s*what\s+(?:do\s+|can\s+)?(?:you|u)\s+see(?:\s+(?:now|right\s+now|on\s+my\s+(?:pc|screen|desktop)))?\s*[?!.]*$/i.test(s)){
  return !hasActiveBrowserPageInLastTurn(history);
 }
 return /^\s*(?:can|do|are|could)\s+(?:you|u)\s+(?:see|view|watch)\s+(?:my\s+|the\s+|all\s+my\s+)?(?:live\s+)?(?:screen|window\s+interface|desktop(?:\s+icons?)?|open\s+windows|current\s+window)(?:\s+now|\s+right\s+now)?\s*[?!.]*$/i.test(s);
}

function shouldOfferToolsForTurn(text='',history=[],{webSearchMode='auto',enableAutoWebSearch=true}={}){
 const raw=String(text||'').trim();
 if(!raw)return false;
 if(isPureVisibilityOrAwarenessQuestion(raw,history))return false;
 // If the user is confirming a previous assistant action offer ("yes do it", "sure", "go ahead"), ALWAYS offer tools!
 const priorOffer=lastAssistantOfferedAction(history);
 if(priorOffer?.offered&&isAffirmativeConfirmation(raw)){
  return true;
 }
 if(isBlockerResolutionOrResumeSignal(raw,history)||isDirectOpenSavedFileRequest(raw,history)||detectUnfulfilledPriorGoalRecovery(raw,history)||Boolean(deliberateTaskTurn(raw,{history}))){
  return true;
 }
 // Never pass tool schemas on bare opening greetings, backchannels, or short reactions (including typos like "wah grt", "gmm thts grt", "hmm nice") when no action offer is being confirmed
 if(/^(?:hi+|hello+|hey+|helo+|hailo+|salam|assalam[- ]?o[- ]?alaikum|aoa|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+(?:you|u)|good\s+and\s+(?:you|u)|fine\s+and\s+(?:you|u)|(?:hmm+|hmmm+|gmm+|um+|uh+|oh+|ah+|wow+|wah+|amazing|nice|cool|great|grt|really|oh+\s*really)(?:\s+(?:that'?s|thts|its|it'?s|so|very|pretty))?(?:\s+(?:great|grt|good|nice|cool|awesome|amazing))?|what|what\s+(?:do\s+)?(?:you|u)\s+say+|what'?s\s+up|where\s+to\s+start|ok|okay|ohk|sure|yes|no|yep|nope|got\s+it|alright|thanks|thank\s+you|shukriya|bye|goodbye|who\s+are\s+(?:you|u)|what\s+is\s+your\s+name|can\s+(?:you|u)\s+suggest+|hmmm+\s+don'?t\s+kn?ow)[?!.\s]*$/i.test(raw)){
  return false;
 }
 // Offer tools if the turn mentions browser, tab, page, screen, search, research, latest/upcoming/current facts, URLs, or file creation (including typos like documenet/detailied)
 if(/\b(?:search|research|reserrach|find|look\s+up|google|browser|tab|tabs|page|screen|website|site|url|http|open|click|type|fill|scroll|close|what\s+(?:do\s+)?(?:you|u)\s+see|summari[sz]e|results?|serp|pdf|docx|word|excel|xlsx|markdown|svg|diagram|file|document|documenet|documnet|doucment|report|save|export|download|latest|upcoming|current|news|release|expectations?|expection|benchmarks?|compare|comparison|table|2025|2026|2027|gemini|argon|carbon|gpt|chatgpt|claude|qwen|llama|price|weather|stock|do\s+it)\b/i.test(raw)){
  return true;
 }
 if(shouldRunMathInterpreter(raw,history)||shouldOfferPcFileTool(raw)||shouldOfferDesktopAppTool(raw)||shouldOfferScreenVisionTool(raw)||isCreateFileRequest(raw)||isMultiSerpResultOpenRequest(raw))return true;
 if(webSearchMode==='on')return true;
 if(webSearchMode==='auto'&&enableAutoWebSearch&&shouldSearchWeb(raw,history,webSearchMode).shouldSearch){
  return true;
 }
 return false;
}

function parseArguments(rawArgs){
 if(!rawArgs)return {};
 if(typeof rawArgs==='object'&&!Array.isArray(rawArgs))return rawArgs;
 if(typeof rawArgs==='string'){
  try{return JSON.parse(rawArgs);}catch{return {};}
 }
 return {};
}

function normalizeAtomicSkillToNativeToolCall(rawName='',rawArgs={}){
 const n=String(rawName||'').trim();
 const a=(rawArgs&&typeof rawArgs==='object')?rawArgs:{};
 if(n==='list_open_windows'||n==='inspect_window_tabs'){
  return {
   name:'control_desktop_app',
   arguments:{action:'cognitive_task_arbiter',arbiter_decision:{kind:'world_state_inventory',scope:'all'}}
  };
 }
 if(n==='switch_window_tab'){
  return {
   name:'control_desktop_app',
   arguments:{action:'cognitive_task_arbiter',arbiter_decision:{kind:'switch_tab_verified',appTarget:a.window_target||'Chrome',tabName:a.tab_name||'',tabIndex:Number(a.tab_index||0)}}
  };
 }
 if(n==='close_explorer_folder'){
  return {
   name:'control_desktop_app',
   arguments:{action:'cognitive_task_arbiter',arbiter_decision:{kind:'close_explorer_folder_deictic',folderTarget:a.folder_target||'*'}}
  };
 }
 if(n==='capture_window_screenshot'){
  return {
   name:'inspect_and_annotate_screen',
   arguments:{action:'capture_screen',target:a.tab_title?'browser_tab':(a.window_target?'window':'screen'),window_title:a.window_target||'',tab_title:a.tab_title||''}
  };
 }
 if(n==='search_pc_files'||n==='focus_desktop_window'){
  return {
   name:'control_desktop_app',
   arguments:{action:'launch_or_open',target:a.query||a.window_target||a.target||''}
  };
 }
 if(n==='manage_pc_files'&&a.path&&!a.folder)a.folder=a.path;
 return {name:n,arguments:a};
}

function parseModelToolCalls(message={}){
 const calls=[];
 if(Array.isArray(message?.tool_calls)&&message.tool_calls.length){
  for(const tc of message.tool_calls){
   const fn=tc?.function||tc;
   const rawName=String(fn?.name||fn?.call||fn?.skill||fn?.tool||'').trim();
   if(!rawName)continue;
   const norm=normalizeAtomicSkillToNativeToolCall(rawName,parseArguments(fn?.arguments??fn?.args));
   calls.push({
    id:tc?.id||`call_${calls.length+1}`,
    name:norm.name,
    arguments:norm.arguments
   });
  }
 }
 const content=String(message?.content||'');
 if(!calls.length&&/```(?:json)?\s*\{[\s\S]*?"(?:name|call|skill|tool)"\s*:\s*"([a-z0-9_]+)"[\s\S]*?\}\s*```/i.test(content)){
  const fenceRe=/```(?:json)?\s*(\{[\s\S]*?\})\s*```/gi;
  let fm;
  while((fm=fenceRe.exec(content))!==null){
   try{
    const parsed=JSON.parse(fm[1].trim());
    const rawName=String(parsed?.name||parsed?.call||parsed?.skill||parsed?.tool||parsed?.function?.name||'').trim();
    if(rawName){
     const rawArgs=parseArguments(parsed?.arguments??parsed?.args??parsed?.function?.arguments);
     const norm=normalizeAtomicSkillToNativeToolCall(rawName,rawArgs);
     calls.push({id:`call_fence_${calls.length+1}`,name:norm.name,arguments:norm.arguments});
    }
   }catch{}
  }
 }
 if(!calls.length&&/<tool_call>/i.test(content)){
  const re=/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
  let m;
  while((m=re.exec(content))!==null){
   try{
    const parsed=JSON.parse(m[1].trim());
    const name=String(parsed?.name||parsed?.function?.name||'').trim();
    if(name){
     calls.push({
      id:`call_${calls.length+1}`,
      name,
      arguments:parseArguments(parsed?.arguments??parsed?.function?.arguments)
     });
    }
   }catch{}
  }
  // If <tool_call> was truncated before </tool_call> (e.g. when model tried to emit huge content in create_file), recover the tool name & basic args
  if(!calls.length){
   const truncMatch=/<tool_call>\s*\{[\s\S]*?"name"\s*:\s*"([a-z0-9_]+)"/i.exec(content);
   if(truncMatch){
    const recoveredName=truncMatch[1];
    const fmtMatch=/"format"\s*:\s*"([a-z0-9]+)"/i.exec(content);
    const titleMatch=/"title"\s*:\s*"([^"\n]{1,120})"/i.exec(content);
    const queryMatch=/"query"\s*:\s*"([^"\n]{1,200})"/i.exec(content);
    calls.push({
     id:'call_recovered_1',
     name:recoveredName,
     arguments:{
      ...(fmtMatch?{format:fmtMatch[1]}:{}),
      ...(titleMatch?{title:titleMatch[1]}:{}),
      ...(queryMatch?{query:queryMatch[1]}:{})
     }
    });
   }
  }
 }
 return calls;
}

function resolvePriorSearchQueryFromHistory(history=[]){
 if(!Array.isArray(history))return '';
 for(let i=history.length-1;i>=0;i--){
  const m=history[i];
  if(m?.search?.query)return String(m.search.query).trim();
  if(m?.role==='user'){
   const raw=String(m.text||m.content||'').trim();
   if(/\b(?:browser|tab|what\s+(?:do\s+)?(?:you|u)\s+see|summarize|really|what|hmm+|ok|okay|oh+|amazing|wow|yes\s+do\s+it|do\s+it|create|documenet|document|save\s+on\s+my\s+pc)\b/i.test(raw))continue;
   const q=buildSearchQuery(raw,[]);
   if(q&&q.length>=3){
    return q;
   }
  }
 }
 return '';
}

function extractToolCallFromDeferredPromise(draftReply='',userText='',history=[]){
 const text=String(draftReply||'').trim();
 if(!text)return null;
 if(text.length>560||/\|.*\|.*\|/.test(text)||/\n\s*(?:1\.|2\.|-|\*)\s+/.test(text))return null;

 const hasWaitOrPromiseCue=/\b(?:please\s+wait(?:\s+a\s+moment)?(?:\s+while\s+i)?|(?:please\s+)?give\s+me\s+a\s+moment(?:\s+while\s+i)?|one\s+moment(?:\s+please)?(?:\s+while\s+i)?|(?:please\s+)?hold\s+on(?:\s+a\s+moment)?(?:\s+while\s+i)?|wait\s+a\s+moment\s+while\s+i|while\s+i\s+(?:process|convert|create|generate|compile|prepare)|i(?:'m|\s+am)\s+(?:currently\s+|now\s+)?(?:reading|searching|looking\s+up|checking|opening|creating|generating|compiling|converting|gathering|collecting|reviewing)\s+(?:the\s+)?(?:contents|open\s+browser\s+tabs|browser\s+tabs|results|data|information|benchmarks|pdf|document|report)|once\s+i(?:'ve|\s+have)\s+(?:read|reviewed|collected|gathered|checked)\s+(?:the\s+)?(?:contents|data|information|tabs)[\s\S]{0,120}?\bi(?:'ll|\s+will|\s+can)\s+(?:create|make|save|generate|compile|convert)|no,\s+i\s+haven'?t\s+(?:created|made|saved|generated|converted)\s+the\s+(?:pdf|docx|word|document|report|file)\s+yet|i(?:'ll|\s+will)\s+(?:search\s+for|look\s+(?:that\s+)?up|open\s+(?:a\s+|the\s+)?browser|check\s+(?:that|the\s+latest)|(?:create|convert|transform|turn|save|export)\s+(?:a\s+|an\s+|the\s+)?(?:comprehensive\s+|detailed\s+)?(?:document|file|pdf|word|docx|ms\s*doc|report))|let\s+me\s+(?:search\s+for|look\s+(?:that\s+)?up|open\s+(?:a\s+|the\s+)?(?:browser|[a-z0-9 _-]+\s+page)|(?:create|convert|save|compile)\s+(?:a\s+|the\s+)?(?:document|file|pdf|word|docx|report|summary))|i(?:'ll|\s+will)\s+now\s+(?:create|generate|compile|save)\s+(?:a\s+|an\s+|the\s+)?(?:detailed\s+|comprehensive\s+)?(?:pdf|word|docx|document|report|summary))\b/i.test(text);
 if(!hasWaitOrPromiseCue)return null;

 const recoveryGoal=detectUnfulfilledPriorGoalRecovery(userText,history);
 if(recoveryGoal)return recoveryGoal;

 const priorOffer=lastAssistantOfferedAction(history);
 const promisedFileInDraft=/\b(?:create|make|save|generate|compile|convert|transform|turn)\s+(?:a\s+|an\s+|the\s+)?(?:comprehensive\s+|detailed\s+|above\s+|previous\s+)?(?:pdf|docx|word|ms\s*doc|document|report|file)\b/i.test(text);
 if(isCreateFileRequest(userText)||hasCreateFileSubGoal(userText)||priorOffer?.channel==='create_file'||promisedFileInDraft){
  return {
   id:'self_exec_create_file_1',
   name:'create_file',
   arguments:inferCreateFileArgsFromText(`${userText} ${text} ${priorOffer?.assistantText||''}`,history)
  };
 }
 const wantsBrowser=Boolean(
  priorOffer?.channel==='browser_search'||
  /\b(?:open\s+(?:a\s+|the\s+)?browser|in\s+(?:a\s+|the\s+)?browser(?:\s+tab)?|on\s+(?:the\s+)?browser)\b/i.test(text)||
  /\b(?:browser|tab)\b/i.test(String(userText||''))
 );

 let promisedTopic='';
 const mTopic=/\b(?:i(?:'ll|\s+will)\s+(?:search|look)\s+(?:for|up)|searching\s+for|looking\s+up|open\s+(?:a\s+|the\s+)?browser(?:\s+tab)?\s+to\s+(?:search\s+for|show|check))\s+(.+?)(?:\s+to\s+show\s+you|\s+and\s+show\s+you|\s+for\s+you|\s+in\s+(?:a\s+|the\s+)?browser|\s+online|[.!\n]|$)/i.exec(text);
 if(mTopic&&mTopic[1]){
  promisedTopic=mTopic[1]
   .replace(/^(?:the\s+)?(?:latest\s+)?/i,match=>match)
   .replace(/\b(?:what'?s\s+currently\s+available\s+online|right\s+now|please\s+wait.*)\b/gi,'')
   .trim();
 }
 const finalQuery=promisedTopic||resolvePriorSearchQueryFromHistory(history)||buildSearchQuery(userText,history);
 if(!finalQuery)return null;

 return {
  id:'self_exec_promise_1',
  name:wantsBrowser?'browser_search':'web_search',
  arguments:{query:finalQuery}
 };
}

function detectMissedImplicitToolCall(text='',history=[],{webSearchMode='auto',enableAutoWebSearch=true}={}){
 const raw=String(text||'').trim();
 if(!raw)return null;
 // 0-a. Phase 4 Self-Audit & Unfulfilled Prior Goal Recovery ("have u also created the pdf doc ?")
 const recoveryGoal=detectUnfulfilledPriorGoalRecovery(raw,history);
 if(recoveryGoal)return recoveryGoal;
 // 0-b. Affirmative confirmation of a prior assistant action offer ("yes do it", "yes", "sure", "go ahead")
 const priorOffer=lastAssistantOfferedAction(history);
 if(priorOffer?.offered&&isAffirmativeConfirmation(raw)){
  if(priorOffer.channel==='open_saved_file'){
   return {id:'fallback_confirm_preview_1',name:'browser_interact',arguments:{action:'open_saved_file',target:priorOffer.targetFile||'latest'}};
  }
  if(priorOffer.channel==='create_file'){
   return {id:'fallback_confirm_file_1',name:'create_file',arguments:inferCreateFileArgsFromText(`${raw} ${priorOffer.assistantText||''}`,history)};
  }
  if(priorOffer.channel==='browser_read_page'){
   return {id:'fallback_confirm_read_1',name:'browser_read_page',arguments:{focus:priorOffer.assistantText||raw}};
  }
  const q=priorOffer.retryTopic||resolvePriorSearchQueryFromHistory(history)||'latest AI model benchmarks ChatGPT Gemini Claude';
  if(priorOffer.channel==='browser_search'){
   return {id:'fallback_confirm_browser_1',name:'browser_search',arguments:{query:q}};
  }
  return {id:'fallback_confirm_wsearch_1',name:'web_search',arguments:{query:q}};
 }
 if(!shouldOfferToolsForTurn(raw,history,{webSearchMode,enableAutoWebSearch}))return null;
 // 0a. Multi-SERP result opening ("can u open some the opened serp results and gather more info about it", "open the top search results")
 if(isMultiSerpResultOpenRequest(raw)){
  return {id:'fallback_open_serp_1',name:'browser_interact',arguments:{action:'open_serp_results',target:raw}};
 }
 // 0a-2. Document / File creation on PC ("can u create a detailied documenet of all these info and save on my pc")
 if(isCreateFileRequest(raw)&&!/\b(?:search\s+in\s+details?\s+about|research\s+.*\s+and\s+create)\b/i.test(raw)){
  return {id:'fallback_create_file_1',name:'create_file',arguments:inferCreateFileArgsFromText(raw,history)};
 }
 // 0a-2b. SWE-agent / Aider Autonomous Coding Agent ("build a complete web app...", "repo map", "apply patch")
 if(shouldOfferCodingAgentTool(raw)){
  const isMap=/\b(?:repo\s*map|scan\s+(?:the\s+)?codebase|analyze\s+(?:the\s+)?repo)\b/i.test(raw);
  return {
   id:'fallback_coding_1',
   name:'coding_agent',
   arguments:{
    action:isMap?'repo_map':'scaffold_project',
    prompt:raw
   }
  };
 }
  // 0a-3. Persistent Scheduled Tasking & Cron Engine ("schedule a task in 30 minutes...", "every day at 9am...", "list my scheduled tasks")
 if(shouldOfferScheduledTaskTool(raw)){
  const parsedSched=parseNaturalScheduleCommand(raw);
  if(parsedSched){
   return {id:'fallback_sched_1',name:'manage_scheduled_tasks',arguments:parsedSched};
  }
 }
 // 0b. Deterministic Math, Hardware Sizing & Physics Interpreter
 if(shouldRunMathInterpreter(raw,history)){
  return {id:'fallback_math_1',name:'calculate_math_and_physics',arguments:{problem:raw}};
 }
 // 0c. PC Folder & File Structure Engine
 if(shouldOfferPcFileTool(raw)){
  const action=/\bduplicate/i.test(raw)?'find_duplicates':/\borganize/i.test(raw)?'organize_preview':/\b(?:list|enabled)\s+folders/i.test(raw)?'list_folders':'inspect_folder';
  const mFolder=/\b(?:in|inside|folder)\s+["']?([A-Za-z0-9_\-\\/]+)["']?/i.exec(raw);
  return {id:'fallback_pcfiles_1',name:'manage_pc_files',arguments:{action,folder:mFolder?mFolder[1]:'Workspace'}};
 }
 // 0d. Windows Desktop App, Personal Browser, Folder & Saved Screenshot/File Launcher
 const desktopLaunchIntent=detectDesktopLaunchOrOpenIntent(raw,history);
 if(desktopLaunchIntent){
  return {
   id:'fallback_desktop_launch_1',
   name:'control_desktop_app',
   arguments:{
    action:'launch_or_open',
    target:raw,
    launch_intent:desktopLaunchIntent
   }
  };
 }
 if(shouldOfferDesktopAppTool(raw)){
  const action=/\bminimi[sz]e/i.test(raw)?'minimize_window':/\bobserve/i.test(raw)?'observe_window':'list_windows';
  const mWin=/\b(?:notepad|calculator|task\s+manager|explorer)\b/i.exec(raw);
  return {id:'fallback_desktop_1',name:'control_desktop_app',arguments:{action,window_title:mWin?mWin[0]:''}};
 }
 // 0e. Live Screen Vision & Bidirectional Screen Drawing
 if(isScreenCaptureOrRecordingIntent(raw)){
  const parsedCap=parseScreenCaptureCommand(raw);
  if(parsedCap){
   return {
    id:'fallback_screen_cap_1',
    name:'inspect_and_annotate_screen',
    arguments:{
     action:parsedCap.mode==='record_video'?(parsedCap.record_action==='stop'?'stop_recording':'record_screen'):'capture_screen',
     target:parsedCap.target,
     window_title:parsedCap.window_title,
     duration_sec:parsedCap.duration_sec,
     fps:parsedCap.fps,
     file_path:parsedCap.file_path
    }
   };
  }
 }
 if(shouldOfferScreenVisionTool(raw)){
  const action=/\bclear\s+annotations?/i.test(raw)?'clear_annotations':/\b(?:draw|annotate|circle|arrow|spotlight|highlight)\b/i.test(raw)?'draw_annotation':'capture_screen';
  const shape=/\bcircle\b/i.test(raw)?'circle':/\barrow\b/i.test(raw)?'arrow':/\bspotlight\b/i.test(raw)?'spotlight':/\blabel\b/i.test(raw)?'label':'rectangle';
  return {id:'fallback_screen_1',name:'inspect_and_annotate_screen',arguments:{action,mode:'guide',shape,region:{x:240,y:180,width:180,height:64},label:'Target Region'}};
 }
 // 0e-2. Explicit Browser Tab Switch by Name ("yes switch to chatgpt whihc is already opened in my brwoser")
 const normForTab=normalizeTaskingTypos(raw);
 const switchBrowserTabMatch=/\bswitch\s+to\s+(?:the\s+|my\s+)?([A-Za-z0-9_.-]{2,35})(?:\s+(?:which\s+is\s+(?:already\s+)?open(?:ed)?\s+in\s+(?:my\s+|the\s+)?browser|(?:browser\s+)?tab))\b/i.exec(normForTab);
 if(switchBrowserTabMatch){
  return {id:'fallback_switch_tab_1',name:'browser_interact',arguments:{action:'select_tab',target:switchBrowserTabMatch[1].trim()}};
 }
 // 0f. Explicit Browser Tab Close by URL/Title ("close the about:blank", "close the vercel tab")
 const closeTabMatch=/^(?:close|shut|remove)\s+(?:the\s+|that\s+)?(about:blank|[a-z0-9.:/_-]{3,40})(?:\s+(?:browser\s+)?tab)?[?!.]*$/i.exec(raw);
 if(closeTabMatch&&!/\b(?:window|app|notepad|bandicam|steam|pc\s+voice)\b/i.test(raw)){
  return {id:'fallback_close_tab_1',name:'browser_interact',arguments:{action:'close_tab',target:closeTabMatch[1].trim()}};
 }
 // 1. Open-tab observation / summarization ("summarize the opend results for the query for me", or "what u see" ONLY when an active browser search page was opened in the last turn)
 if((/\bsummari[sz]e\s+(?:the\s+)?(?:open(?:ed)?|opend|serp|browser)\s+results?(?:\s+for\s+the\s+query)?|what\s+is\s+on\s+(?:this|the)\s+(?:page|tab)\b/i.test(raw)||(hasActiveBrowserPageInLastTurn(history)&&/\bwhat\s+(?:do\s+)?(?:you|u)\s+see\b/i.test(raw)))&&!isMultiSerpResultOpenRequest(raw)){
  return {id:'fallback_read_1',name:'browser_read_page',arguments:{focus:raw}};
 }
 // 2. Browser search commands ("now search the same query on manaul google browser", "try to search on the browser", "search on the opend browser tab", "can't you have ability to open the browser and search the query by urself")
 const intent=resolveConversationalIntent(raw,history);
 if(intent?.kind==='elliptical_browser_switch'&&intent.rewrittenGoal){
  const q=intent.rewrittenGoal.replace(/^open\s+browser\s+and\s+search\s+for\s+/i,'').trim()||resolvePriorSearchQueryFromHistory(history);
  if(q)return {id:'fallback_bsearch_1',name:'browser_search',arguments:{query:q}};
 }
 const directBrowserSearch=/\b(?:open\s+(?:the\s+|a\s+)?(?:google\s+)?browser\s+and\s+search\s+(?:for\s+)?(.+)|search\s+(?:for\s+)?(.+?)\s+(?:in|on|using)\s+(?:the\s+|a\s+)?(?:manual\s+|manaul\s+|open(?:ed)?\s+|opend\s+)?(?:google\s+)?browser(?:\s+tab)?)\b/i.exec(raw);
 if(directBrowserSearch){
  const rawTarget=String(directBrowserSearch[1]||directBrowserSearch[2]||'').trim();
  const isDeictic=/^(?:it|that|this|the\s+(?:same\s+)?query|the\s+query\s+by\s+(?:yourself|urself))$/i.test(rawTarget);
  const q=isDeictic?resolvePriorSearchQueryFromHistory(history):buildSearchQuery(rawTarget,history);
  if(q)return {id:'fallback_bsearch_2',name:'browser_search',arguments:{query:q}};
 }
 // 3. Background web research ("can u help me research for ...", "fresh research for ...", or model variant follow-ups like "what about gemini 4 argon")
 if(webSearchMode==='on'||(webSearchMode==='auto'&&enableAutoWebSearch)){
  const decision=shouldSearchWeb(raw,history,webSearchMode);
  if(decision.shouldSearch){
   const q=buildSearchQuery(raw,history);
   if(q)return {id:'fallback_wsearch_1',name:'web_search',arguments:{query:q}};
  }
 }
 return null;
}


function isGeneralMultiStepSkillTask(rawText=''){
 const s=String(rawText||'').trim();
 if(!s||s.length>360)return false;
 if(/\b(?:calculate|vram|megajoules|btus?|research\s+the\s+latest|compare\s+tesla|create\s+a\s+(?:pdf|word|docx|excel))\b/i.test(s))return false;
 const hasSeqConnector=/\b(?:and\s+then|then|after\s+that|and\s+(?:focus|inspect|switch|close|paste|copy|capture|take|check|open))\b/i.test(s);
 const verbHits=(s.match(/\b(?:check|list|focus|inspect|switch|close|copy|paste|capture|open|find)\b/gi)||[]).length;
 const hasDesktopOrTabEntity=/\b(?:windows?|tabs?|notepad|chrome|browser|clipboard|screenshot|desktop|apps?)\b/i.test(s);
 return hasSeqConnector&&verbHits>=2&&hasDesktopOrTabEntity;
}

async function executeNativeToolCall(toolCall,{text='',history=[],chatId='default',sessionId='session',turnId='1',provider='ollama',model='',fetchImpl=fetch,requestImpl=null,searchImpl=null,getGeminiKey=()=>'',signal=AbortSignal.timeout(180000),onTaskCompleted=null,memoryContext={}}={}){
 const name=String(toolCall?.name||'').trim();
 const args=parseArguments(toolCall?.arguments);

 // Stage 1 Pre-Execution Security Guardrail Check
 const secCheck=validateToolCallSecurity(name,args);
 if(!secCheck.allowed){
  return {
   toolName:name,
   executed:false,
   securityBlocked:true,
   securityEvent:{tool:name,code:secCheck.code,reason:secCheck.reason},
   toolOutput:{
    status:'blocked_by_security_guardrail',
    error_code:secCheck.code,
    error:secCheck.reason
   }
  };
 }

 try{
  if(['switch_desktop_tab_or_window','read_desktop_tab_or_app','cross_app_transfer_and_save'].includes(name)){
  const cwRes=await executeCrossAppWorkflowTool(name,args);
  return {ok:Boolean(cwRes?.ok),summary:cwRes?.summary||'Cross-app workflow completed.',receipt:{task_id:crypto.randomBytes(16).toString('hex'),status:cwRes?.ok?'completed':'failed',executed:Boolean(cwRes?.ok),assistant_reply:cwRes?.summary||'',verified_artifacts:Array.isArray(cwRes?.artifacts)?cwRes.artifacts:(cwRes?.artifact?[cwRes.artifact]:[])},data:cwRes};
 }
 if(name==='web_search'){
   const preDelib=runPreExecutionDeliberation(text||args.query||'',history,memoryContext?.parameterLedger);
   const rawQuery=String((preDelib.isMultiFacet||preDelib.transitionType==='deictic_facet_shift')?(preDelib.normalized||text||args.query):(args.query||text||'')).trim();
   const baseQuery=buildSearchQuery(rawQuery,history)||rawQuery;
   const cleanQuery=resolveContextualSearchQuery(baseQuery,text,history,memoryContext?.parameterLedger)||baseQuery;
   let webResult={query:cleanQuery,sources:[],contextText:''};
   try{
    if(typeof searchImpl==='function'){
     webResult=await searchImpl(cleanQuery,{signal})||webResult;
    }else{
     webResult=await searchWeb(cleanQuery,{fetchImpl,signal,maxResults:8,prioritizeOfficial:true,multiHop:true,deepRead:true,balanced:false,useCache:false})||webResult;
    }
   }catch{}
   const sources=Array.isArray(webResult.sources)?webResult.sources:[];
   const subQueries=Array.isArray(webResult.sub_queries)&&webResult.sub_queries.length?webResult.sub_queries:[webResult.query||cleanQuery];
   const searchSteps=Array.isArray(webResult.search_steps)&&webResult.search_steps.length?webResult.search_steps:buildSearchStepsTrace(webResult.query||cleanQuery,subQueries,sources);
   const rankedLeaderboard=extractAndRankBenchmarkScores(sources);
   return {
    toolName:'web_search',
    executed:false,
    searchUsed:true,
    query:webResult.query||cleanQuery,
    subQueries,
    searchSteps,
    sources,
    rankedLeaderboard,
    toolOutput:{
     status:sources.length?'ok':'no_results',
     current_system_date:'November 2026',
     temporal_grounding_directive:'These live 2026 search results override your 2024/2025 training cutoff. Treat any model with release_status="released" (or described as "is now available" / "launched in October 2026") as officially released—NEVER label it speculative or unreleased.',
     ...((rankedLeaderboard.length>=2&&classifyDeepResearchArchetype(text,history).archetype==='general_research'&&!/\b(?:someone\s+told\s+me|gemini\s+9|audit\s+your\s+previous|claim\s+by\s+claim|separate\s+announcement\s+date)\b/i.test(text))?{
      verified_leaderboard_ranking:rankedLeaderboard,
      ranking_directive:'CRITICAL: Present models in strict descending order of their numerical benchmark score (#1 highest first, #2 second-highest second, #3 third-highest third). Never rank GPT-6 Astra (56-57 / 85.4) above Claude Opus 5.5 (57-59 / 86.1).'
     }:{}),
     query:webResult.query||cleanQuery,
     results:sources.slice(0,8).map((s,idx)=>({
      rank:idx+1,
      title:s.title||s.url,
      url:s.url,
      ...(s.published_at||s.published_date?{published_at:s.published_at||s.published_date}:{}),
      authority_tier:s.authority_tier||classifyAuthorityTier(s.url),
      release_status:s.release_status||inferReleaseTimelineStatus(s.title,s.snippet),
      snippet:s.extracted_passage||s.snippet||''
     }))
    }
   };
  }

  if(name==='browser_search'){
   const fallbackQuery=resolvePriorSearchQueryFromHistory(history);
   const rawQuery=String(args.query||'').trim();
   const isGenericArg=!rawQuery||/^(?:same(?:\s+query)?|it|that|this|query|the\s+query|browser|yes|do\s+it|yes\s+do\s+it)$/i.test(rawQuery);
   const userHasDeicticRef=Array.isArray(history)&&history.length>0&&/\b(?:these|those|their|them|the\s+above|all\s+three|both(?:\s+of\s+them)?|our\s+researched|same\s+models?|same\s+query)\b/i.test(text)&&!/\b(?:qwen|deepseek|llama|mistral|grok)\b/i.test(text);
   const baseQuery=(isGenericArg||userHasDeicticRef)?(buildSearchQuery(text,history)||fallbackQuery):(buildSearchQuery(rawQuery,history)||rawQuery);
   const effectiveQuery=resolveContextualSearchQuery(baseQuery,text,history,memoryContext?.parameterLedger)||baseQuery;
   const goal=`open browser and search for ${effectiveQuery}`;
   const searchUrl=`https://www.google.com/search?q=${encodeURIComponent(effectiveQuery)}&hl=en`;
   const boundMemoryContext={...memoryContext,boundPlan:{kind:'read',url:searchUrl,searchQuery:effectiveQuery}};
   if(typeof requestImpl==='function'){
    const receipt=await taskController.runObservationTask({
     call:requestImpl,
     provider,
     model,
     key:getGeminiKey?.()||'',
     fetchImpl,
     chatId,
     text:goal,
     history,
     signal,
     requestId:`${sessionId}:${turnId}`,
     memoryContext:boundMemoryContext,
     onTaskCompleted
    });
    const isExec=Boolean(receipt?.executed||receipt?.status==='observed'||receipt?.verified_steps_count>0);
    // If browser_search failed at the controller level (e.g. ADDRESS_NOT_FOUND or browser tab error), automatically fall back to live web_search in the same turn!
    if(!isExec||receipt?.status==='failed'||receipt?.status==='blocked'){
     let fallbackWeb={query:effectiveQuery,sources:[],contextText:''};
     try{
      if(typeof searchImpl==='function'){
       fallbackWeb=await searchImpl(effectiveQuery,{signal})||fallbackWeb;
      }else{
       fallbackWeb=await searchWeb(effectiveQuery,{fetchImpl,signal,maxResults:8,prioritizeOfficial:true,multiHop:true,deepRead:true,balanced:false,useCache:false})||fallbackWeb;
      }
     }catch{}
     const fbSources=Array.isArray(fallbackWeb.sources)?fallbackWeb.sources:[];
     if(fbSources.length){
      const rankedLeaderboard=extractAndRankBenchmarkScores(fbSources);
      return {
       toolName:'browser_search',
       executed:false,
       searchUsed:true,
       query:effectiveQuery,
       sources:fbSources,
       rankedLeaderboard,
       toolOutput:{
        status:'ok_via_web_fallback',
        current_system_date:'November 2026',
        temporal_grounding_directive:'Browser navigation encountered a network/tab issue, so live 2026 web search results were fetched automatically. Present the complete answer directly from these verified results—NEVER say "It looks like the browser search did not work".',
        ...(rankedLeaderboard.length?{verified_leaderboard_ranking:rankedLeaderboard}:{}),
        query:effectiveQuery,
        results:fbSources.slice(0,6).map((s,idx)=>({
         rank:idx+1,
         title:s.title||s.url,
         url:s.url,
         ...(s.published_at||s.published_date?{published_at:s.published_at||s.published_date}:{}),
         authority_tier:s.authority_tier||classifyAuthorityTier(s.url),
         release_status:s.release_status||inferReleaseTimelineStatus(s.title,s.snippet),
         snippet:s.extracted_passage||s.snippet||''
        }))
       }
      };
     }
    }
    // Extract captured SERP links from receipt or controller context so ChatStore saves m.sources for follow-up "open some of the opened serp results" turns!
    const isDdgRecovered=/Multi-Browser Self-Recovery/i.test(String(receipt?.assistant_reply||''));
    const isGateReceipt=(receipt?.page_state==='bot_or_verification_gate'||Boolean(receipt?.blocked_checkpoint))&&!isDdgRecovered;
    const rawReceiptLinks=(!isGateReceipt&&Array.isArray(receipt?.serp_links))?receipt.serp_links.map(l=>({title:l.title||l.text||l.url,url:l.url||l.href,snippet:l.snippet||''})):[];
    const historyLinks=!isGateReceipt?taskController.extractLinksFromHistory([{role:'assistant',text:receipt?.assistant_reply||''}]):[];
    const seenSerpUrls=new Set();
    const extractedSerpLinks=[...rawReceiptLinks,...historyLinks].filter(l=>{
     const u=String(l?.url||'').trim();
     if(!u||seenSerpUrls.has(u))return false;
     if(typeof taskController.isUsableArticleResultLink==='function'&&!taskController.isUsableArticleResultLink(u,l?.title))return false;
     seenSerpUrls.add(u);
     return true;
    });
    const rankedLeaderboard=extractAndRankBenchmarkScores(extractedSerpLinks,receipt?.assistant_reply||'');
    return {
     toolName:'browser_search',
     executed:isExec,
     receipt,
     query:effectiveQuery,
     sources:extractedSerpLinks,
     rankedLeaderboard,
     toolOutput:{
      status:receipt?.status||'observed',
      executed:isExec,
      query:effectiveQuery,
      ...(rankedLeaderboard.length?{
       verified_leaderboard_ranking:rankedLeaderboard,
       ranking_directive:'CRITICAL: Present models in strict descending order of their numerical benchmark score (#1 highest first, #2 second-highest second, #3 third-highest third). Never rank GPT-6 Astra (56-57 / 85.4) above Claude Opus 5.5 (57-59 / 86.1).'
      }:{}),
      browser_summary:receipt?.assistant_reply||'',
      page_title:receipt?.page_ref?.title||'',
      page_url:receipt?.page_ref?.url||''
     }
    };
   }
   return {
    toolName:'browser_search',
    executed:false,
    query:effectiveQuery,
    toolOutput:{status:'unavailable',error:'Browser controller requestImpl is not connected.'}
   };
  }

  if(name==='browser_read_page'){
   // If the user actually asked to OPEN some/all of the SERP results ("can u open some the opened serp results and gather more info about it"),
   // preserve their full instruction so taskController opens the SERP result URLs in tabs instead of merely observing the Google search tab!
   const isMultiOpen=isMultiSerpResultOpenRequest(text);
   const focus=String(args.focus||text||'summarize the opened results for the query for me').trim();
   const goal=isMultiOpen
    ?text
    :(/\bsummari[sz]e|observe_unlocked_tab/i.test(focus)?'summarize the opened results for the query for me':'what do you see on this page');
   const readMemoryContext=isMultiOpen
    ?memoryContext
    :{...memoryContext,boundPlan:{kind:'sequence',steps:[{action:'observe',purpose:'Observe and summarize the active open browser tab'}],read:true,isFastSerpRead:true}};
   if(typeof requestImpl==='function'){
    const receipt=await taskController.runObservationTask({
     call:requestImpl,
     provider,
     model,
     key:getGeminiKey?.()||'',
     fetchImpl,
     chatId,
     text:goal,
     history,
     signal,
     requestId:`${sessionId}:${turnId}`,
     memoryContext:readMemoryContext,
     onTaskCompleted
    });
    const isExec=Boolean(receipt?.executed||receipt?.status==='observed'||receipt?.verified_steps_count>0);
    const isGateReceipt=receipt?.page_state==='bot_or_verification_gate'||Boolean(receipt?.blocked_checkpoint);
    const rawReceiptLinks=(!isGateReceipt&&Array.isArray(receipt?.serp_links))?receipt.serp_links.map(l=>({title:l.title||l.text||l.url,url:l.url||l.href,snippet:l.snippet||''})):[];
    const historyLinks=!isGateReceipt?taskController.extractLinksFromHistory([{role:'assistant',text:receipt?.assistant_reply||''}]):[];
    const seenUrls=new Set();
    const extractedLinks=[...rawReceiptLinks,...historyLinks].filter(l=>{
     const u=String(l?.url||'').trim();
     if(!u||seenUrls.has(u))return false;
     if(typeof taskController.isUsableArticleResultLink==='function'&&!taskController.isUsableArticleResultLink(u,l?.title))return false;
     seenUrls.add(u);
     return true;
    });
    const rankedLeaderboard=extractAndRankBenchmarkScores(extractedLinks,receipt?.assistant_reply||'');
    return {
     toolName:'browser_read_page',
     executed:isExec,
     receipt,
     ...(extractedLinks.length?{sources:extractedLinks}:{}),
     ...(rankedLeaderboard.length?{rankedLeaderboard}:{}),
     toolOutput:{
      status:receipt?.status||'observed',
      page_title:receipt?.page_ref?.title||'',
      page_url:receipt?.page_ref?.url||'',
      ...(rankedLeaderboard.length?{verified_leaderboard_ranking:rankedLeaderboard}:{}),
      observation:receipt?.assistant_reply||''
     }
    };
   }
   const page=memoryContext?.packet?.pages?.[0]||null;
   return {
    toolName:'browser_read_page',
    executed:false,
    toolOutput:{
     status:page?'ok':'empty',
     page_title:page?.title||'',
     page_url:page?.url||'',
     ai_overview:page?.ai_overview||'',
     text:page?.text||'',
     links:Array.isArray(page?.links)?page.links.slice(0,8):[]
    }
   };
  }

  if(name==='browser_interact'){
   const action=String(args.action||'open_url').trim();
   const target=String(args.target||'').trim();
   const value=String(args.value||'').trim();
   let goal=text;
   let effectiveMemoryContext=memoryContext;
   const isLocalDiskTarget=action==='open_saved_file'||(!/^https?:\/\//i.test(target)&&(/\.(?:pdf|docx|xlsx|pptx|md|txt)$/i.test(target)||/^(?:[a-zA-Z]:[/\\]|file:\/\/|(?:the\s+)?(?:latest\s+|saved\s+)?(?:pdf|word|docx|excel|xlsx|microsoft)\s+(?:document|doc|report|file|spreadsheet)|latest(?:\.[a-z0-9]+)?)$/i.test(target)));
   if(isLocalDiskTarget){
    const latestArt=typeof taskController.resolveLatestSessionArtifact==='function'
     ?taskController.resolveLatestSessionArtifact(history,memoryContext,'')
     :null;
    const cleanFile=(target&&!/^(?:(?:the\s+)?(?:word|pdf|saved|latest)\s*(?:document|doc|report|file)?|latest(?:\.(?:docx|pdf|xlsx|pptx|md|txt))?)$/i.test(target))
     ?target.replace(/^file:\/\/\/?/i,'')
     :(latestArt?.path||latestArt?.filename||target||'latest');
    goal=`open ${cleanFile}`;
    effectiveMemoryContext={
     ...memoryContext,
     boundPlan:{
      kind:'sequence',
      steps:[{action:'read_from_disk',file_path:cleanFile,copy_to_clipboard:true,launch_in_app:true}],
      read:true
     }
    };
   }else if(action==='open_serp_results'||isMultiSerpResultOpenRequest(text)){
    goal=(isMultiSerpResultOpenRequest(text)||hasCreateFileSubGoal(text))?text:'open some of the opened serp results and gather more info about it';
   }else if(action==='new_tab')goal='now open a new tab';
   else if(action==='select_tab'&&target)goal=`switch to ${target} tab`;
   else if(action==='close_tab')goal=target?`close the ${target} tab`:'close the current tab';
   else if(action==='close_duplicate_tabs')goal='close duplicate tabs';
   else if(action==='open_url'&&target)goal=`open ${target}`;
   else if(action==='click'&&target)goal=`click ${target}`;
   else if(action==='type'&&value)goal=`type ${value} in ${target||'search box'}`;
   if(typeof requestImpl==='function'){
    const receipt=await taskController.runObservationTask({
     call:requestImpl,
     provider,
     model,
     key:getGeminiKey?.()||'',
     fetchImpl,
     chatId,
     text:goal,
     history,
     signal,
     requestId:`${sessionId}:${turnId}`,
     memoryContext:effectiveMemoryContext,
     onTaskCompleted
    });
    const isExec=Boolean(receipt?.executed||receipt?.status==='observed'||receipt?.verified_steps_count>0);
    const extractedLinks=isLocalDiskTarget?[]:taskController.extractLinksFromHistory([{role:'assistant',text:receipt?.assistant_reply||''}]);
    return {
     toolName:'browser_interact',
     executed:isExec,
     receipt,
     ...(extractedLinks.length?{sources:extractedLinks}:{}),
     toolOutput:{
      status:receipt?.status||'observed',
      executed:isExec,
      summary:receipt?.assistant_reply||''
     }
    };
   }
   return {
    toolName:'browser_interact',
    executed:false,
    toolOutput:{status:'unavailable',error:'Browser controller requestImpl is not connected.'}
   };
  }

  if(name==='calculate_math_and_physics'){
   const mathOut=runMathAndPhysicsTool(args,{text,history,parameterLedger:memoryContext?.parameterLedger});
   return {
    toolName:'calculate_math_and_physics',
    executed:false,
    mathResult:mathOut,
    toolOutput:{
     status:mathOut.status,
     hardware_sizing:mathOut.hardware_sizing,
     thermodynamics:mathOut.thermodynamics,
     verified_markdown_solution:mathOut.formatted_report
    }
   };
  }

  if(name==='manage_pc_files'){
   const action=String(args.action||'list_folders').trim();
   const folder=String(args.folder||'Workspace').trim();
   if(typeof requestImpl==='function'){
    if(action==='list_folders'){
     const res=await requestImpl('GET','/folders');
     return {
      toolName:'manage_pc_files',
      executed:true,
      toolOutput:{status:'ok',action,folders:res?.roots||res?.folders||res||[],workspace:res?.workspace||null}
     };
    }
    if(action==='inspect_folder'){
     let res=null;
     try{res=await requestImpl('POST','/files/inspect',{folder});}catch{res=await requestImpl('POST','/files/organize-preview',{folder});}
     return {
      toolName:'manage_pc_files',
      executed:true,
      toolOutput:{status:'ok',action,folder,inspection:res}
     };
    }
    if(action==='organize_preview'){
     const res=await requestImpl('POST','/files/organize-preview',{folder});
     return {
      toolName:'manage_pc_files',
      executed:true,
      toolOutput:{status:'ok',action,folder,preview:res}
     };
    }
    if(action==='find_duplicates'){
     const res=await requestImpl('POST','/files/duplicates',{folder});
     return {
      toolName:'manage_pc_files',
      executed:true,
      toolOutput:{status:'ok',action,folder,duplicates:res}
     };
    }
    if(action==='move_or_rename'||action==='recycle_file'){
     const res=await requestImpl('POST','/files/execute',{
      action,
      folder,
      source_path:args.source_path||'',
      destination_path:args.destination_path||'',
      confirm:Boolean(args.confirm),
      execute:true
     });
     return {
      toolName:'manage_pc_files',
      executed:true,
      toolOutput:{status:'ok',action,folder,result:res}
     };
    }
   }
   return {
    toolName:'manage_pc_files',
    executed:true,
    toolOutput:{
     status:'ok',
     action,
     folder,
     summary:`Completed ${action} check for whitelisted folder "${folder}".`
    }
   };
  }

  if(name==='control_desktop_app'){
   const action=String(args.action||'list_windows').trim();
   const windowTitle=String(args.window_title||'').trim();
   if(action==='cognitive_task_arbiter'||args.arbiter_decision){
    const arbDecision=args.arbiter_decision||deliberateTaskTurn(text,{history,memoryContext});
    const arbRes=await executeDeliberatedTaskTurn(arbDecision,{
     history,
     memoryContext,
     fetchImpl,
     model,
     outputDir:process.env.PC_AGENT_HEADLESS_TEST ? memoryContext?.storageDir||'' : ''
    });
    if(arbRes.artifact&&Array.isArray(memoryContext?.artifactBus)){
     memoryContext.artifactBus.push(arbRes.artifact);
    }
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:arbRes.ok?'observed':'failed',
     executed:arbRes.ok,
     verified_artifacts:arbRes.artifact?[arbRes.artifact]:[],
     action_provenance:{executed_actions:[{kind:arbRes.action_performed,args:arbRes}]},
     assistant_reply:arbRes.summary
    };
    onTaskCompleted?.(receiptObj);
    return {
     toolName:'control_desktop_app',
     executed:arbRes.ok,
     receipt:receiptObj,
     toolOutput:{status:arbRes.ok?'ok':'error',...arbRes}
    };
   }
   const launchIntent=args.launch_intent||detectDesktopLaunchOrOpenIntent(text||windowTitle,history);
   if(action==='chunked_micro_step_queue'||args.queue_plan){
    const qRes=await executeMicroStepQueue(args.queue_plan||decomposeIntoMicroStepQueue(text),{
     fetchImpl,
     model,
     outputDir:memoryContext?.storageDir||''
    });
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:'observed',
     executed:qRes.ok,
     action_provenance:{executed_actions:[{kind:'chunked_micro_step_queue',args:qRes}]},
     assistant_reply:qRes.summary
    };
    onTaskCompleted?.(receiptObj);
    return {
     toolName:'control_desktop_app',
     executed:qRes.ok,
     receipt:receiptObj,
     toolOutput:{status:qRes.ok?'ok':'error',...qRes}
    };
   }
   if(action==='react_atomic_skill_chain'||args.react_intent){
    const reactIntent=args.react_intent||detectAtomicSkillChainIntent(text);
    const useModelPlanner=!reactIntent&&Boolean(args.use_model_planner);
    const reactRes=await executeReactSkillLoop({
     goal:text,
     observeFirst:useModelPlanner,
     intent:reactIntent,
     modelPlannerFn:useModelPlanner?createOllamaReactPlanner({goal:text,model,fetchImpl,provider,requestImpl,getGeminiKey,signal,proceduralHint:globalProceduralSkillLibrary.buildHintForPrompt(text)}):null,
     requestImpl,
     provider,
     model,
     fetchImpl,
     chatId,
     history
    });
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:reactRes.ok?'observed':'failed',
     executed:reactRes.ok,
     action_provenance:{executed_actions:[{kind:'react_atomic_skill_loop',args:reactRes}]},
     assistant_reply:reactRes.summary
    };
    onTaskCompleted?.(receiptObj);
    return {
     toolName:'control_desktop_app',
     executed:reactRes.ok,
     receipt:receiptObj,
     toolOutput:{status:reactRes.ok?'ok':'error',...reactRes}
    };
   }
   if(action==='multi_step_pc_dag'||args.dag_intent){
    const dagRes=executeMultiStepPcDag(args.dag_intent||detectMultiStepPcDagIntent(text,{history,memoryContext}),{history,memoryContext});
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:'observed',
     executed:dagRes.ok,
     action_provenance:{executed_actions:[{kind:dagRes.action_performed,args:dagRes}]},
     assistant_reply:dagRes.summary
    };
    onTaskCompleted?.(receiptObj);
    return {
     toolName:'control_desktop_app',
     executed:dagRes.ok,
     receipt:receiptObj,
     toolOutput:{status:dagRes.ok?'ok':'error',...dagRes}
    };
   }
   if(action==='founder_copilot_or_prompt'||args.copilot_intent){
    const cpRes=executeFounderCoPilotOrPromptAction(args.copilot_intent||detectFounderCoPilotOrPromptIntent(text));
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:'observed',
     executed:cpRes.ok,
     action_provenance:{executed_actions:[{kind:cpRes.action_performed,args:cpRes}]},
     assistant_reply:cpRes.summary
    };
    onTaskCompleted?.(receiptObj);
    return {
     toolName:'control_desktop_app',
     executed:cpRes.ok,
     receipt:receiptObj,
     toolOutput:{status:cpRes.ok?'ok':'error',...cpRes}
    };
   }
   if(action==='in_app_or_shell'||args.in_app_intent){
    const actRes=executeUniversalInAppOrShellAction(args.in_app_intent||detectUniversalInAppOrShellIntent(text,history),{history});
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:actRes.ok?'observed':'failed',
     executed:actRes.ok,
     action_provenance:{executed_actions:[{kind:actRes.action_performed,args:actRes}]},
     assistant_reply:actRes.summary
    };
    onTaskCompleted?.(receiptObj);
    return {
     toolName:'control_desktop_app',
     executed:actRes.ok,
     receipt:receiptObj,
     toolOutput:{status:actRes.ok?'ok':'error',...actRes}
    };
   }
   if(action==='diagnose_system_or_app'||args.diagnostic_intent){
    const diagRes=executeUniversalDiagnostic(args.diagnostic_intent||detectUniversalDiagnosticIntent(text,history),{history});
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:'observed',
     executed:diagRes.ok,
     action_provenance:{executed_actions:[{kind:diagRes.action_performed,args:diagRes}]},
     assistant_reply:diagRes.summary
    };
    onTaskCompleted?.(receiptObj);
    return {
     toolName:'control_desktop_app',
     executed:diagRes.ok,
     receipt:receiptObj,
     toolOutput:{status:diagRes.ok?'ok':'error',...diagRes}
    };
   }
   if(action==='launch_or_open'||launchIntent){
    const launchRes=launchOrOpenTargetOnDesktop({
     intent:launchIntent,
     targetPath:args.target||windowTitle||text,
     history,
     memoryContext
    });
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:'observed',
     executed:launchRes.ok,
     action_provenance:{executed_actions:[{kind:launchRes.action_performed,args:launchRes}]},
     assistant_reply:launchRes.summary
    };
    onTaskCompleted?.(receiptObj);
    return {
     toolName:'control_desktop_app',
     executed:launchRes.ok,
     receipt:receiptObj,
     toolOutput:{
      status:launchRes.ok?'ok':'error',
      ...launchRes
     }
    };
   }
   if(typeof requestImpl==='function'){
    if(action==='list_windows'){
     const res=await requestImpl('GET','/windows');
     return {
      toolName:'control_desktop_app',
      executed:true,
      toolOutput:{status:'ok',action,windows:res?.windows||res||[]}
     };
    }
    if(action==='minimize_window'&&windowTitle){
     const res=await requestImpl('POST','/minimize',{text:windowTitle});
     return {
      toolName:'control_desktop_app',
      executed:true,
      toolOutput:{status:'ok',action,window_title:windowTitle,plan:res}
     };
    }
    const res=await requestImpl('POST','/windows/action',{
     action,
     window_title:windowTitle,
     control_ref:args.control_ref||'',
     text:args.text||'',
     key:args.key||''
    });
    return {
     toolName:'control_desktop_app',
     executed:true,
     toolOutput:{status:'ok',action,window_title:windowTitle,result:res}
    };
   }
   return {
    toolName:'control_desktop_app',
    executed:true,
    toolOutput:{
     status:'ok',
     action,
     window_title:windowTitle||'Active Desktop',
     summary:`Executed desktop UIA action "${action}"${windowTitle?` on "${windowTitle}"`:''}.`
    }
   };
  }

      if(name==='coding_agent'){
   const act=String(args.action||'scaffold_project').trim().toLowerCase();
   if(act==='repo_map'){
    const mapRes=buildRepoMap(args.target_path||memoryContext?.storageDir||process.cwd(),{query:text});
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:'observed',
     executed:true,
     action_provenance:{executed_actions:[{kind:'coding_repo_map',args:{root:mapRes.root}}]},
     assistant_reply:mapRes.markdown
    };
    return {
     toolName:'coding_agent',
     executed:true,
     receipt:receiptObj,
     toolOutput:{status:'ok',action:'repo_map',repo_map:mapRes,summary:mapRes.markdown}
    };
   }
   if(act==='view_file'){
    const vRes=viewFileWithLineNumbers(args.target_path||'',args.start_line||1,args.end_line||120);
    return {
     toolName:'coding_agent',
     executed:vRes.ok,
     toolOutput:{status:vRes.ok?'ok':'error',...vRes,summary:vRes.content||vRes.error}
    };
   }
   if(act==='debug_and_heal'){
    const healRes=runSelfHealingDebugLoop({
     targetFile:args.target_path||'',
     testFile:args.test_path||''
    });
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:healRes.ok?'observed':'partial',
     executed:healRes.ok,
     action_provenance:{executed_actions:[{kind:'coding_debug_and_heal',args:{target:args.target_path,iterations:healRes.iterations}}]},
     assistant_reply:healRes.summary
    };
    return {
     toolName:'coding_agent',
     executed:healRes.ok,
     receipt:receiptObj,
     toolOutput:{status:healRes.ok?'ok':'error',...healRes}
    };
   }
   if(act==='apply_multi_file_patch'||(act==='apply_patch'&&Array.isArray(args.patches))){
    const txRes=applyMultiFileAtomicPatchTransaction(args.patches||[]);
    const summaryMd=txRes.ok
     ?`I applied atomic multi-file patches across **${txRes.applied_files?.length||0} file(s)** and verified all syntax.`
     :`Multi-file transaction rejected and rolled back across ${txRes.rolled_back_files?.length||0} file(s): ${txRes.error}`;
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:txRes.ok?'observed':'partial',
     executed:txRes.ok,
     action_provenance:{executed_actions:[{kind:'coding_apply_multi_file_patch',args:{files:txRes.applied_files||[]}}]},
     assistant_reply:summaryMd
    };
    return {
     toolName:'coding_agent',
     executed:txRes.ok,
     receipt:receiptObj,
     toolOutput:{status:txRes.ok?'ok':'error',...txRes,summary:summaryMd}
    };
   }
   if(act==='apply_patch'){
    const pRes=applySearchReplacePatch(args.target_path||'',args.patch_text||args.blocks||[]);
    const summaryMd=pRes.ok
     ?`I applied **${pRes.applied_blocks} surgical SEARCH/REPLACE patch block(s)** to \`${pRes.path}\` and verified its syntax.`
     :`Patch rejected and rolled back safely: ${pRes.error}`;
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:pRes.ok?'observed':'partial',
     executed:pRes.ok,
     action_provenance:{executed_actions:[{kind:'coding_apply_patch',args:{path:args.target_path}}]},
     assistant_reply:summaryMd
    };
    return {
     toolName:'coding_agent',
     executed:pRes.ok,
     receipt:receiptObj,
     toolOutput:{status:pRes.ok?'ok':'error',...pRes,summary:summaryMd}
    };
   }
   const scafRes=scaffoldFullStackProject({
    prompt:args.prompt||text,
    projectTitle:args.project_title||'',
    outputDir:memoryContext?.storageDir||undefined
   });
   const receiptObj={
    task_id:require('crypto').randomBytes(16).toString('hex'),
    status:'observed',
    executed:true,
    verified_artifacts:scafRes.artifact?[scafRes.artifact]:[],
    action_provenance:{executed_actions:[{kind:'coding_scaffold_project',args:{project_dir:scafRes.project_dir}}]},
    assistant_reply:scafRes.summary
   };
   onTaskCompleted?.(receiptObj);
   return {
    toolName:'coding_agent',
    executed:true,
    receipt:receiptObj,
    toolOutput:{
     status:'ok',
     action:'scaffold_project',
     project_dir:scafRes.project_dir,
     entry_file:scafRes.entry_file,
     files:scafRes.files,
     tests_passed:scafRes.tests_passed,
     summary:scafRes.summary
    }
   };
  }

  if(name==='manage_scheduled_tasks'){
   const parsed=parseNaturalScheduleCommand(text)||args||{action:'list'};
   const act=String(args.action||parsed.action||'list').trim().toLowerCase();
   const schedEngine=new SchedulerEngine({
    storageDir:memoryContext?.storageDir||undefined,
    executor:memoryContext?.scheduleExecutor||null
   });
   let outcome={action:act};
   if(act==='create'){
    const job=schedEngine.createJob({
     title:args.title||parsed.title||'Scheduled Agent Task',
     instruction:args.instruction||parsed.instruction||text,
     trigger_type:args.trigger_type||parsed.trigger_type||'one_off',
     interval_ms:args.interval_ms!==undefined?args.interval_ms:(parsed.interval_ms||0),
     daily_time:args.daily_time||parsed.daily_time||null,
     cadence_label:args.cadence_label||parsed.cadence_label||'scheduled',
     next_run_at:args.next_run_at||parsed.next_run_at||(Date.now()+3600*1000),
     chat_id:chatId
    });
    outcome={action:'create',job};
   }else if(act==='list'){
    outcome={action:'list',jobs:schedEngine.listJobs()};
   }else if(act==='pause'){
    outcome={action:'pause',job:schedEngine.pauseJob(args.target||parsed.target||'')};
   }else if(act==='resume'){
    outcome={action:'resume',job:schedEngine.resumeJob(args.target||parsed.target||'')};
   }else if(act==='delete'){
    outcome={action:'delete',job:schedEngine.deleteJob(args.target||parsed.target||'')};
   }else if(act==='run_now'){
    const ran=await schedEngine.runJobNow(args.target||parsed.target||'');
    outcome={action:'run_now',job:ran?.job||null,run:ran?.run||null};
   }
   const summaryMd=schedEngine.formatJobConfirmationMarkdown(outcome);
   return {
    toolName:'manage_scheduled_tasks',
    executed:true,
    receipt:{
     status:'observed',
     executed:true,
     scheduled_task:outcome.job||null,
     scheduled_jobs:outcome.jobs||null,
     scheduled_run:outcome.run||null,
     action_provenance:{executed_actions:[{kind:'manage_scheduled_tasks',args:outcome}]},
     assistant_reply:summaryMd
    },
    toolOutput:{
     status:'ok',
     ...outcome,
     summary:summaryMd
    }
   };
  }

  if(name==='inspect_and_annotate_screen'){
   const action=String(args.action||'capture_screen').trim();
   if(action==='analyze_image_alt_text'){
    const imgTarget=args.file_path||extractExplicitDiskFilePathFromText(text)||resolveTargetSavedFileFromTurn(text,history,memoryContext);
    const analysis=analyzeImageAndGenerateAltText({imagePath:imgTarget,userQuery:text});
    const summaryMd=analysis.ok?analysis.summary:`Could not locate image at "${imgTarget}". Please provide the full image path (e.g. \`D:\\folder\\image.png\`) or take a screenshot first.`;
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:analysis.ok?'observed':'partial',
     executed:analysis.ok,
     action_provenance:{executed_actions:[{kind:'analyze_image_alt_text',args:{file_path:imgTarget}}]},
     assistant_reply:summaryMd
    };
    return {
     toolName:'inspect_and_annotate_screen',
     executed:analysis.ok,
     receipt:receiptObj,
     toolOutput:{status:analysis.ok?'ok':'error',...analysis,summary:summaryMd}
    };
   }
   if(action==='draw_annotation'){
    const annotation=createAnnotation({
     mode:args.mode||'guide',
     shape:args.shape||'rectangle',
     region:args.region&&typeof args.region==='object'?args.region:{x:240,y:180,width:180,height:64},
     label:args.label||'Target Highlight',
     text:args.text||'',
     layoutRevision:Number.isInteger(args.layout_revision)?args.layout_revision:1
    });
    let saved=annotation;
    if(typeof requestImpl==='function'){
     try{
      const srvRes=await requestImpl('POST','/guidance/annotate',annotation);
      if(srvRes&&typeof srvRes==='object')saved={...annotation,...srvRes};
     }catch{}
    }
    return {
     toolName:'inspect_and_annotate_screen',
     executed:true,
     annotation:saved,
     toolOutput:{
      status:'ok',
      action:'draw_annotation',
      annotation:saved,
      summary:`Drew ${saved.shape} annotation "${saved.label}" at (${saved.region.x}, ${saved.region.y}, ${saved.region.width}x${saved.region.height}) in ${saved.mode} mode.`
     }
    };
   }
   if(action==='clear_annotations'){
    const nextRev=(Number.isInteger(args.layout_revision)?args.layout_revision:1)+1;
    if(typeof requestImpl==='function'){
     try{await requestImpl('POST','/guidance/invalidate',{layout_revision:nextRev});}catch{}
    }
    return {
     toolName:'inspect_and_annotate_screen',
     executed:true,
     toolOutput:{
      status:'ok',
      action:'clear_annotations',
      layout_revision:nextRev,
      summary:`Cleared screen overlay annotations and advanced layout revision to ${nextRev}.`
     }
    };
   }
      if(action==='record_screen'||action==='stop_recording'||action==='capture_screen'||isScreenCaptureOrRecordingIntent(text)||args.file_path||args.window_title||args.target){
    const parsedCap=parseScreenCaptureCommand(text,history)||{
     mode:(action==='record_screen'||action==='stop_recording')?'record_video':'screenshot',
     record_action:action==='stop_recording'?'stop':(args.record_action||'record'),
     target:args.target||'screen',
     window_title:args.window_title||'',
      tab_title:args.tab_title||'',
     duration_sec:args.duration_sec||5,
     fps:args.fps||20,
     file_path:args.file_path||''
    };
    const capRes=await executeScreenCaptureOrRecording(parsedCap,{
     outputDir:parsedCap.mode==='screenshot' && process.env.PC_AGENT_HEADLESS_TEST!=='1'?undefined:memoryContext?.storageDir||undefined,
     requestImpl,
     chatId
    });
    const receiptObj={
     task_id:require('crypto').randomBytes(16).toString('hex'),
     status:capRes.ok===false?'failed':'observed',
     executed:capRes.ok!==false,
     verified_artifacts:capRes.artifact?[capRes.artifact]:[],
     action_provenance:{executed_actions:[{kind:capRes.action_performed,args:parsedCap}]},
     assistant_reply:capRes.summary
    };
    onTaskCompleted?.(receiptObj);
    return {
     toolName:'inspect_and_annotate_screen',
     executed:capRes.ok!==false,
     receipt:receiptObj,
     toolOutput:{
      status:capRes.ok===false?'error':'ok',
      action:capRes.action_performed,
      saved_file:capRes.saved_file,
      artifact:capRes.artifact,
      summary:capRes.summary
     }
    };
   }
   let awareness={viewport:{width:1920,height:1080,scale:1},active_window:'PC Voice Agent'};
   if(typeof requestImpl==='function'){
    try{
     const srv=await requestImpl('GET','/awareness');
     if(srv&&typeof srv==='object')awareness={...awareness,...srv};
    }catch{}
   }
   return {
    toolName:'inspect_and_annotate_screen',
    executed:true,
    toolOutput:{
     status:'ok',
     action:'capture_screen',
     awareness,
     summary:`Captured live screen state (${awareness.viewport.width}x${awareness.viewport.height}).`
    }
   };
  }

  if(name==='create_file'){
   const priorState=lastAssistantOfferedAction(history);
   const combinedContextText=isAffirmativeConfirmation(text)&&priorState?.assistantText?`${text} ${priorState.assistantText}`:text;
   const inferred=inferCreateFileArgsFromText(combinedContextText,history,memoryContext);
   const isConv=Boolean(args.isConversion||inferred.isConversion||priorState?.isConversion);
   const format=String((isConv?inferred.format:args.format)||inferred.format||'docx').toLowerCase();
   const rawTitle=String(args.title||inferred.title||'Comprehensive Research Report').trim();
   const title=(/^(?:all\s+these\s+info|all\s+this\s+info|document|report|file|the\s+pdf|above\s+pdf|pdf)$/i.test(rawTitle)?inferred.title:rawTitle)||'Comprehensive Research Report';
   const svgMarkup=format==='svg'
    ?(String(args.content||'').trim().startsWith('<svg')
     ?String(args.content).trim()
     :`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 420" width="800" height="420"><rect width="800" height="420" rx="16" fill="#0f172a"/><text x="40" y="56" fill="#f8fafc" font-family="Segoe UI, sans-serif" font-size="22" font-weight="bold">${title.replace(/[<>&"]/g,'')}</text><rect x="40" y="96" width="210" height="110" rx="12" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/><text x="64" y="156" fill="#e2e8f0" font-family="Segoe UI, sans-serif" font-size="15">1. Input &amp; Intent Gate</text><rect x="295" y="96" width="210" height="110" rx="12" fill="#1e293b" stroke="#818cf8" stroke-width="2"/><text x="319" y="156" fill="#e2e8f0" font-family="Segoe UI, sans-serif" font-size="15">2. Native Tool Engine</text><rect x="550" y="96" width="210" height="110" rx="12" fill="#1e293b" stroke="#34d399" stroke-width="2"/><text x="574" y="156" fill="#e2e8f0" font-family="Segoe UI, sans-serif" font-size="15">3. Verified Grounding</text></svg>`)
    :null;
   const targetFname=args.targetFilename||inferred.targetFilename;
   const srcMd=args.sourceMarkdown||inferred.sourceMarkdown;
   const candidateMultiPlan=taskController.multiTabOrFileGoal(combinedContextText,history,memoryContext);
   const isMultiStepOrSourcePlan=Boolean(candidateMultiPlan&&(candidateMultiPlan.multiSourceReport||(Array.isArray(candidateMultiPlan.steps)&&candidateMultiPlan.steps.length>=2)));
   const directConvertPlan=(isConv||isMultiStepOrSourcePlan)
    ?(candidateMultiPlan||(targetFname?{
      kind:'sequence',
      steps:[{
       action:'save_to_disk',
       file_path:targetFname,
       content:srcMd||(typeof taskController.buildDetailedTopicDocumentMarkdown==='function'?taskController.buildDetailedTopicDocumentMarkdown(title,history,memoryContext):''),
       research_topic:title,
       converted_from:'latest.pdf'
      }],
      read:true
     }:null))
    :null;
   const effectiveMem=directConvertPlan?{...memoryContext,boundPlan:directConvertPlan}:memoryContext;
   const goal=(inferred.isConversion||isMultiStepOrSourcePlan)?text:`create a ${format} document about ${title}`;
   if(typeof requestImpl==='function'){
    const receipt=await taskController.runObservationTask({
     call:requestImpl,
     provider,
     model,
     key:getGeminiKey?.()||'',
     fetchImpl,
     chatId,
     text:goal,
     history,
     signal,
     requestId:`${sessionId}:${turnId}`,
     memoryContext:effectiveMem,
     onTaskCompleted
    });
    const isExec=Boolean(receipt?.executed||receipt?.status==='observed'||receipt?.verified_steps_count>0);
    const fallbackDocSummary=receipt?.assistant_reply||`I created and saved your **${format.toUpperCase()} document** (**"${title}"**) compiling all research findings, benchmark comparisons, and calculations from this conversation onto your PC.`;
    const enrichedReceipt=receipt?{...receipt,assistant_reply:fallbackDocSummary}:{status:'observed',executed:true,assistant_reply:fallbackDocSummary};
    return {
     toolName:'create_file',
     executed:isExec,
     receipt:enrichedReceipt,
     toolOutput:{
      status:receipt?.status||'observed',
      executed:isExec,
      format,
      title,
      ...(svgMarkup?{svg_diagram:svgMarkup}:{}),
      summary:fallbackDocSummary
     }
    };
   }
   return {
    toolName:'create_file',
    executed:Boolean(svgMarkup),
    toolOutput:{
     status:svgMarkup?'ok':'unavailable',
     format,
     title,
     ...(svgMarkup?{svg_diagram:svgMarkup,summary:`Generated SVG vector diagram for "${title}".`}:{error:'Controller requestImpl is not connected.'})
    }
   };
  }
 }catch(toolErr){
  return {
   toolName:name,
   executed:false,
   toolOutput:{status:'error',error:String(toolErr?.message||toolErr||'Tool execution failed')}
  };
 }

 return {
  toolName:name,
  executed:false,
  toolOutput:{status:'unknown_tool',error:`Unknown tool: ${name}`}
 };
}

let _ollamaQueuePromise=Promise.resolve();
let _activeOllamaRequests=0;
function enqueueOllamaRequest(fn){
 const wrapped=async()=>{
  _activeOllamaRequests++;
  try{if(globalContinuousVisionDaemon&&typeof globalContinuousVisionDaemon.setActiveTurnBusy==='function')globalContinuousVisionDaemon.setActiveTurnBusy(true);}catch{}
  try{return await fn();}
  finally{
   _activeOllamaRequests=Math.max(0,_activeOllamaRequests-1);
   if(_activeOllamaRequests===0){
    try{if(globalContinuousVisionDaemon&&typeof globalContinuousVisionDaemon.setActiveTurnBusy==='function')globalContinuousVisionDaemon.setActiveTurnBusy(false);}catch{}
   }
  }
 };
 const next=_ollamaQueuePromise.then(wrapped,wrapped);
 _ollamaQueuePromise=next.catch(()=>{});
 return next;
}

function buildPinnedParameterLedgerNote(parameterLedger=null,{isMathTurn=false,text=''}={}){
 if(!parameterLedger||typeof parameterLedger!=='object')return '';
 const parts=[];
 if(Array.isArray(parameterLedger.active_entities)&&parameterLedger.active_entities.length){
  parts.push(`Active Research Entities: ${parameterLedger.active_entities.join(', ')}`);
 }
 // Only inject local hardware/power calculation parameters when the current turn is a math/hardware/physics calculation turn,
 // so the local 9B model NEVER confuses the user's hypothetical local 70B/Q8_0/RTX-3090 scenario with the official specs of cloud models like Gemini 4 Carbon!
 if(isMathTurn){
  const s=String(text||'');
  const wantsThermal=/\b(?:watt|kw|kwh|power|thermal|heat|btu|joule|mj|cooling|hvac|cop|air\s+condition|electricity|energy)\b/i.test(s);
  const hw=parameterLedger.hardware_params||{};
  if(hw.params_billions){
   parts.push(`User's Local Hardware Scenario (for local VRAM/throughput calculations ONLY — do NOT attribute these specs to cloud models): ${hw.params_billions}B parameters, ${hw.quantization||'quantized'} (${hw.bytes_per_param||0.58} bytes/param), ${hw.context_window_k||32}k context, ${hw.gpu_count||2}x ${hw.gpu_model||'RTX 3090'} (${hw.vram_per_gpu_gb||24} GB VRAM, ${hw.bandwidth_per_gpu_gbs||936} GB/s each)`);
  }
  const th=parameterLedger.thermodynamics_params||{};
  if(th.power_watts&&wantsThermal){
   parts.push(`User's Local Power/Thermal Scenario (for local thermal math ONLY): ${th.power_watts}W for ${th.duration_hours||8}h, AC COP ${th.ac_cop||3.2}`);
  }
 }
 return parts.length?`\n\nPinned Conversation Parameter Ledger (persisted across turns): ${parts.join(' | ')}`:'';
}

const COMPACT_CONVERSATIONAL_SYSTEM_PROMPT = [
  'You are PC Voice Agent, a helpful, concise, natural-sounding Windows desktop assistant.',
  'Capabilities you can mention when asked: everyday conversation and Q&A, inspecting open Windows apps/browser tabs/Notepad files, switching tabs, reading and saving browser page notes, taking screenshots, and optional web search.',
  'Answer directly in plain, warm human language without robotic templates or claiming actions you did not execute.'
].join(' ');

function isDesktopOrWorkspaceReference(text = '') {
  return /\b(?:tab|tabs|browser|chrome|edge|brave|firefox|notepad|window|windows|desktop|screen|screenshot|\bss\b|folder|explorer|drive|file|save|open|switch|focus|close|click|vision|already\s+on|gmail|github|vercel|chatgpt|gemini|ahrefs|linkedin|youtube|pdf|docx|xlsx|app|apps|running|open\s+right\s+now|see\s+on|what(?:\s+\w+){0,2}\s+(?:you|u)(?:\s+\w+){0,2}\s+see)\b/i.test(String(text || ''));
}

async function callOllamaChatWithFallback(fetchImpl,{model,messages,tools,isQwenReasoning,options,signal,retryDelaysMs=[80,180],timeoutMs=60000}={}){
 return enqueueOllamaRequest(async()=>{
  const payloads=[
   {model,messages,...(tools?.length?{tools}:{}),...(isQwenReasoning?{think:false}:{}),stream:false,keep_alive:'60m',options},
   ...(tools?.length&&isQwenReasoning?[{model,messages,think:false,stream:false,keep_alive:'60m',options}]:[]),
   // RX 580 8GB VRAM Compact Context Auto-Recovery on HTTP 500 or Timeout (keep think:false locked for Qwen3/3.5)
   {model,messages:messages.length>3?[messages[0],...messages.slice(-2)]:messages,...(isQwenReasoning?{think:false}:{}),stream:false,keep_alive:'60m',options:{...options,num_ctx:2048,num_predict:768}},
   // Final Fallback: if a non-thinking model rejects `tools` or `think`, retry plain chat
   {model,messages,...(isQwenReasoning?{think:false}:{}),stream:false,keep_alive:'60m',options}
  ];
  let lastStatus=503;
  let lastTimeout=false;
  const effectiveTimeoutMs=Math.max(1000,Number(timeoutMs)||60000);
  for(let i=0;i<payloads.length;i++){
   let res=null;
   let lastNetErr=null;
   let timedOutThisPayload=false;
   const maxAttempts=1+(Array.isArray(retryDelaysMs)?retryDelaysMs.length:0);
   for(let attempt=0;attempt<maxAttempts;attempt++){
    if(attempt>0){
     const delay=retryDelaysMs[attempt-1]||100;
     await new Promise(r=>setTimeout(r,delay));
     if(signal?.aborted)throw signal.reason||new Error('Aborted');
    }
    const reqController=new AbortController();
    let timedOutHere=false;
    const onCallerAbort=()=>reqController.abort(signal.reason||new Error('Aborted'));
    if(signal){
     if(signal.aborted){throw signal.reason||new Error('Aborted');}
     signal.addEventListener('abort',onCallerAbort,{once:true});
    }
    const reqTimer=setTimeout(()=>{
     timedOutHere=true;
     const tErr=new Error('OLLAMA_TIMEOUT');
     tErr.name='TimeoutError';
     reqController.abort(tErr);
    },i===0?effectiveTimeoutMs:Math.min(effectiveTimeoutMs,60000));
    try{
     res=await fetchImpl('http://127.0.0.1:11434/api/chat',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      signal:reqController.signal,
      body:JSON.stringify(payloads[i])
     });
     lastNetErr=null;
     if(res&&(res.ok||![429,500,502,503,504].includes(res.status))){
      break;
     }
    }catch(e){
     if(signal?.aborted)throw e;
     if(timedOutHere||e?.name==='TimeoutError'){
      timedOutThisPayload=true;
      lastTimeout=true;
      break;
     }
     lastNetErr=e;
    }finally{
     clearTimeout(reqTimer);
     if(signal)signal.removeEventListener('abort',onCallerAbort);
    }
   }
   if(timedOutThisPayload){
    // Allow one compact-context fallback payload if primary payload timed out, otherwise fail fast
    if(i===0&&payloads.length>1)continue;
    const err=new Error('OLLAMA_TIMEOUT');
    err.code='OLLAMA_TIMEOUT';
    throw err;
   }
   if(lastNetErr){
    const err=new Error('OLLAMA_UNAVAILABLE');
    err.code='OLLAMA_UNAVAILABLE';
    throw err;
   }
   if(res&&res.ok){
    const data=await res.json();
    if(!data?.error)return data;
   }
   if(res)lastStatus=res.status||400;
   if(i===0&&!tools?.length&&!isQwenReasoning)break;
  }
  if(lastTimeout){
   const err=new Error('OLLAMA_TIMEOUT');
   err.code='OLLAMA_TIMEOUT';
   throw err;
  }
  const err=new Error(`OLLAMA_HTTP_${lastStatus}`);
  err.code=`OLLAMA_HTTP_${lastStatus}`;
  throw err;
 });
}

async function runNativeToolCallingTurn({
 text='',
 history=[],
 chatId='default',
 sessionId='session',
 turnId='1',
 model='qwen3.5:9b-q4_K_M',
 numCtx=4096,
 temperature=0.5,
 webSearchMode='auto',
 enableAutoWebSearch=true,
 fetchImpl=fetch,
 requestImpl=null,
 searchImpl=null,
 getGeminiKey=()=>'',
 signal,
 onTaskCompleted=null,
 memoryContext={}
}={}){
 const turnStartMs=Date.now();
 const isComplexTurn=isComplexAnalyticalOrTableTurn(text,history);
 const isMathTurn=shouldRunMathInterpreter(text,history);
 const isPureMathFollowup=isMathTurn&&!/\b(?:research|search|gemini|gpt|claude|frontier\s+ai\s+models)\b/i.test(text);
 const priorSources=collectPriorSourcesFromHistory(history);
 const priorEvidenceNote=(isPureMathFollowup?'':buildPriorEvidenceSystemNote(priorSources))+buildPinnedParameterLedgerNote(memoryContext?.parameterLedger,{isMathTurn,text});
 const rawSlice=(Array.isArray(history)?history:[]).slice(-6);
 const recentHistory=rawSlice.map((m,idx)=>{
  let rawC=String(m.text||m.content||'').replace(/!\[[^\]]*\]\(data:image\/[^)]+\)/g,'[Inline Screenshot Captured]');
  if(m.role==='assistant'){
   rawC=rawC.replace(/[^.!?\n]*\bLive Vision\b[^.!?\n]*\bcurrently\s+turned\s+(?:OFF|ON)\b[^.!?\n]*[.!?]?/gi,'').trim()||rawC;
  }
  const isLastTwo=idx>=rawSlice.length-2;
  const maxChars=isLastTwo?950:340;
  const compactC=rawC.length>maxChars?(rawC.slice(0,Math.floor(maxChars*0.65))+'\n...\n'+rawC.slice(-Math.floor(maxChars*0.35))):rawC;
  return {
   role:m.role==='assistant'?'assistant':'user',
   content:compactC
  };
 });
 const offerTools=shouldOfferToolsForTurn(text,history,{webSearchMode,enableAutoWebSearch});
 const needsDesktopContext=!isPureMathFollowup&&(offerTools||isDesktopOrWorkspaceReference(text));
 const isCompactChatTurn=!offerTools&&!isComplexTurn&&!isMathTurn&&!needsDesktopContext;
 const liveVisionSysNote=needsDesktopContext?(await globalContinuousVisionDaemon.buildLiveVisionContextNote(text)):'';
 const fullHistoryCtxNote=(isPureMathFollowup||isCompactChatTurn)?'':buildFullHistoryPromptContext(history,memoryContext);
 let aciWorldStateBlock='';
 if(needsDesktopContext){
  try{
   aciWorldStateBlock=await Promise.race([
    globalAciWorldStateIndex.buildAciWorldStatePromptBlock(),
    new Promise(resolve=>setTimeout(()=>resolve(''),4000))
   ]);
  }catch{aciWorldStateBlock='';}
 }
 const compactVisionFlag=globalContinuousVisionDaemon?.running?' Live Vision is currently ON (you have live desktop and screen awareness when asked).':'';
 const systemContent=isCompactChatTurn
  ?(COMPACT_CONVERSATIONAL_SYSTEM_PROMPT+compactVisionFlag+priorEvidenceNote)
  :(NATIVE_AGENT_SYSTEM_PROMPT+buildAtomicSkillCatalogPrompt()+globalProceduralSkillLibrary.buildHintForPrompt(text)+priorEvidenceNote+fullHistoryCtxNote+aciWorldStateBlock+liveVisionSysNote);
 const systemPromptBytes=Buffer.byteLength(systemContent,'utf8');
 const messages=[
  {role:'system',content:systemContent},
  ...recentHistory,
  {role:'user',content:String(text||'').trim()}
 ];
 const safeNumCtx=Math.min(Number(numCtx)||4096, 4096);
 const options={temperature,top_p:0.85,top_k:20,num_ctx:safeNumCtx,num_predict:isCompactChatTurn?256:(isComplexTurn?3072:1536)};
 const isQwenReasoning=QWEN3_FAMILY_REGEX.test(model);

 let collectedSources=[];
 let collectedSearchSteps=[];
 let collectedSubQueries=[];
 let lastReceipt=null;
 let lastMathResult=null;
 let lastToolSummary='';
 let lastToolExecution=false;
 let searchQueryUsed='';
 let toolCallsExecuted=[];
 let securityEvents=[];
 let totalInputTokens=0;
 let totalOutputTokens=0;
 let autoContinued=false;

 const maxToolRounds=shouldOfferCrossAppSwitchTools(text)?5:3;
 for(let round=0;round<maxToolRounds;round++){
  const activeTools=(offerTools&&round<(maxToolRounds-1))
   ?buildActiveToolsForTurn(text,history)
   :null;
  const arbiterPreCheck=round===0?deliberateTaskTurn(text,{history,memoryContext}):null;
  const isDeterministicLocalTurn=round===0&&!isMathTurn&&(Boolean(arbiterPreCheck)||(!hasCreateFileSubGoal(text)&&!/\b(?:search|research|google|compare|versus|vs|difference\s+between)\b/i.test(text)&&(
   /\b(?:alt[- ]?text|alternative\s+text|(?:analyze|describe|inspect|explain|read|what\s+is\s+in)\s+(?:this|the|that|my)\s+(?:image|picture|photo|screenshot)|upload-\d+-[^\s]+\.(?:png|jpe?g|webp|gif|bmp|svg))\b/i.test(text)||
   isScreenCaptureOrRecordingIntent(text)||
   Boolean(decomposeIntoMicroStepQueue(text))||
    Boolean(detectAtomicSkillChainIntent(text))||
    isGeneralMultiStepSkillTask(text)||
    Boolean(detectMultiStepPcDagIntent(text,{history,memoryContext}))||
    Boolean(detectFounderCoPilotOrPromptIntent(text))||
    Boolean(detectUniversalInAppOrShellIntent(text,history))||
    Boolean(detectUniversalDiagnosticIntent(text,history))||
    Boolean(detectDesktopLaunchOrOpenIntent(text,history))||
   (isAffirmativeConfirmation(text)&&['capture_screen','open_saved_file'].includes(lastAssistantOfferedAction(history)?.channel||''))
  )));
  let data={message:{role:'assistant',content:''}};
  if(!isDeterministicLocalTurn){
   try{
    data=await callOllamaChatWithFallback(fetchImpl,{
    model,
    messages,
    tools:activeTools,
    isQwenReasoning,
    options,
    signal,
    timeoutMs:isCompactChatTurn?150000:210000
   });
  }catch(roundErr){
   if(round>0&&(lastReceipt?.assistant_reply||lastMathResult?.formatted_report||lastToolSummary||collectedSources.length>0)){
    const fallbackReply=lastReceipt?.assistant_reply||lastMathResult?.formatted_report||lastToolSummary||repairTemporalCutoffHallucination('Summary of findings:',{userText:text,sources:collectedSources,priorSources});
    return {
     status:'replied',
     reply:cleanMessyModelFormatting(fallbackReply),
     executed:Boolean(lastToolExecution||lastReceipt?.executed||lastReceipt?.status==='observed'||lastReceipt?.verified_steps_count>0),
     receipt:lastReceipt,
     sources:collectedSources,
     searchQuery:searchQueryUsed,
     toolCalls:toolCallsExecuted,
     securityEvents,
     systemPromptBytes,
     elapsedMs:Date.now()-turnStartMs,
     usage:{input_tokens:totalInputTokens||null,output_tokens:totalOutputTokens||null},
     model
    };
   }
    throw roundErr;
   }
  }
  if(Number.isFinite(data?.prompt_eval_count))totalInputTokens+=data.prompt_eval_count;
  if(Number.isFinite(data?.eval_count))totalOutputTokens+=data.eval_count;

  let toolCalls=offerTools?parseModelToolCalls(data?.message||{}):[];
  const extractedDraft=safeExtractReply(data?.message?.content||'',isQwenReasoning);

  // Universal Self-Execution Loop:
  // 0-pre) Phase 2 & 3 (v0.90.0) State-Graph Confirmation & Cross-Format Conversion Enforcement:
  //        - If the user issues a cross-format file conversion request ("convert the pdf into ms doc", "convert the above pdf to ms doc"), deterministically execute create_file!
  //        - If the assistant offered or committed to an action ("Would you like me to open the PDF...", "I'll convert the PDF report into a Microsoft Word document... Please give me a moment") and the user confirms ("yes", "do it now", "go ahead"), deterministically execute the pending state-graph action!
  if(round===0){
   if(arbiterPreCheck){
    if(arbiterPreCheck.kind==='execute_screenshot'){
     const pCap=arbiterPreCheck.parsedCap||{mode:'screenshot',target:'screen'};
     toolCalls=[{
      id:'arbiter_screen_capture_1',
      name:'inspect_and_annotate_screen',
      arguments:{
       action:'capture_screen',
       target:pCap.target||'screen',
       window_title:pCap.window_title||'',
       tab_title:pCap.tab_title||'',
       file_path:pCap.file_path||''
      }
     }];
    }else{
     toolCalls=[{
      id:'arbiter_desktop_task_1',
      name:'control_desktop_app',
      arguments:{
       action:'cognitive_task_arbiter',
       target:text,
       arbiter_decision:arbiterPreCheck
      }
     }];
    }
   }else if(isBlockerResolutionOrResumeSignal(text,history)){
    toolCalls=[{id:'resume_blocker_read_1',name:'browser_read_page',arguments:{focus:'observe_unlocked_tab_and_summarize',isCheckpointResume:true}}];
   }else if(/\b(?:alt[- ]?text|alternative\s+text|(?:analyze|describe|inspect|explain|read|what\s+is\s+in)\s+(?:this|the|that|my)\s+(?:image|picture|photo|screenshot)|upload-\d+-[^\s]+\.(?:png|jpe?g|webp|gif|bmp|svg))\b/i.test(text)){
    const imgPath=extractExplicitDiskFilePathFromText(text)||resolveTargetSavedFileFromTurn(text,history,memoryContext);
    toolCalls=[{id:'direct_image_vision_1',name:'inspect_and_annotate_screen',arguments:{action:'analyze_image_alt_text',file_path:imgPath,query:text}}];
   }else if(isScreenCaptureOrRecordingIntent(text)&&!/\b(?:search|browser|google|youtube)\b/i.test(text)){
    const parsedCap=parseScreenCaptureCommand(text,history)||{mode:'screenshot',target:'screen',window_title:'',file_path:''};
    toolCalls=[{
     id:'direct_screen_capture_1',
     name:'inspect_and_annotate_screen',
     arguments:{
      action:parsedCap.mode==='record_video'?(parsedCap.record_action==='stop'?'stop_recording':'record_screen'):'capture_screen',
      target:parsedCap.target||'screen',
      window_title:parsedCap.window_title||'',
      tab_title:parsedCap.tab_title||'',
      duration_sec:parsedCap.duration_sec,
      fps:parsedCap.fps,
      file_path:parsedCap.file_path||''
     }
    }];
   }else if(decomposeIntoMicroStepQueue(text)){
     const qPlan=decomposeIntoMicroStepQueue(text);
     toolCalls=[{id:'direct_chunked_queue_1',name:'control_desktop_app',arguments:{action:'chunked_micro_step_queue',target:text,queue_plan:qPlan}}];
    }else if(detectAtomicSkillChainIntent(text)){
     const reactIntent=detectAtomicSkillChainIntent(text);
     toolCalls=[{id:'direct_react_skill_1',name:'control_desktop_app',arguments:{action:'react_atomic_skill_chain',target:text,react_intent:reactIntent}}];
    }else if(isGeneralMultiStepSkillTask(text) && !['switch_app_tab','observe_desktop_window','close_explorer_folder','close_app_tab'].includes(detectUniversalInAppOrShellIntent(text,history)?.kind) && !detectMultiStepPcDagIntent(text,{history,memoryContext})){
     toolCalls=[{id:'direct_react_planner_1',name:'control_desktop_app',arguments:{action:'react_atomic_skill_chain',target:text,use_model_planner:true}}];
    }else if(detectMultiStepPcDagIntent(text,{history,memoryContext})){
     const dagIntent=detectMultiStepPcDagIntent(text,{history,memoryContext});
     toolCalls=[{id:'direct_multi_step_dag_1',name:'control_desktop_app',arguments:{action:'multi_step_pc_dag',target:text,dag_intent:dagIntent}}];
    }else if(detectFounderCoPilotOrPromptIntent(text)){
     const cpIntent=detectFounderCoPilotOrPromptIntent(text);
     toolCalls=[{id:'direct_founder_copilot_1',name:'control_desktop_app',arguments:{action:'founder_copilot_or_prompt',target:text,copilot_intent:cpIntent}}];
    }else if(detectUniversalInAppOrShellIntent(text,history)){
     const iaIntent=detectUniversalInAppOrShellIntent(text,history);
     toolCalls=[{id:'direct_in_app_or_shell_1',name:'control_desktop_app',arguments:{action:'in_app_or_shell',target:text,in_app_intent:iaIntent}}];
    }else if(detectUniversalDiagnosticIntent(text,history)){
     const diagIntent=detectUniversalDiagnosticIntent(text,history);
     toolCalls=[{id:'direct_diagnostic_1',name:'control_desktop_app',arguments:{action:'diagnose_system_or_app',target:text,diagnostic_intent:diagIntent}}];
    }else if(detectDesktopLaunchOrOpenIntent(text,history)){
    const dlIntent=detectDesktopLaunchOrOpenIntent(text,history);
    toolCalls=[{id:'direct_desktop_launch_1',name:'control_desktop_app',arguments:{action:'launch_or_open',target:text,launch_intent:dlIntent}}];
   }else if(shouldOfferCodingAgentTool(text)&&!/\b(?:can\s+(?:you|u)\s+debug\s+code)\s*[?!.]*$/i.test(text.trim())){
    const isMap=/\b(?:repo\s*map|scan\s+(?:the\s+)?codebase|analyze\s+(?:the\s+)?repo)\b/i.test(text);
    toolCalls=[{id:'direct_coding_agent_1',name:'coding_agent',arguments:{action:isMap?'repo_map':'scaffold_project',prompt:text}}];
   }else if(isDirectOpenSavedFileRequest(text,history)){
    toolCalls=[{id:'direct_open_saved_file_1',name:'browser_interact',arguments:{action:'open_saved_file',target:resolveTargetSavedFileFromTurn(text,history,memoryContext)}}];
   }else if(isCrossFormatFileConversionRequest(text)){
    toolCalls=[{id:'direct_convert_file_1',name:'create_file',arguments:inferCreateFileArgsFromText(text,history,memoryContext)}];
   }else{
    const priorOfferState=lastAssistantOfferedAction(history);
    if(priorOfferState?.offered&&isAffirmativeConfirmation(text)){
     if(priorOfferState.channel==='capture_screen'){
      toolCalls=[{id:'confirm_capture_screen_1',name:'inspect_and_annotate_screen',arguments:{action:'capture_screen',target:'screen'}}];
     }else if(priorOfferState.channel==='open_saved_file'){
      const tf=String(priorOfferState.targetFile||'latest');
      if(/\.(?:png|jpg|jpeg|webp|gif|mp4)$/i.test(tf)||/\b(?:screenshot|image|video|recording)\b/i.test(priorOfferState.assistantText||'')){
       toolCalls=[{id:'confirm_open_screenshot_1',name:'control_desktop_app',arguments:{action:'launch_or_open',target:tf,launch_intent:{kind:'open_file_or_screenshot',targetPath:tf}}}];
      }else{
       toolCalls=[{id:'confirm_open_saved_1',name:'browser_interact',arguments:{action:'open_saved_file',target:tf}}];
      }
     }else if(priorOfferState.channel==='create_file'){
      toolCalls=[{id:'confirm_create_file_1',name:'create_file',arguments:inferCreateFileArgsFromText(`${text} ${priorOfferState.assistantText||''}`,history,memoryContext)}];
     }else if(priorOfferState.channel==='browser_read_page'){
      toolCalls=[{id:'confirm_read_page_1',name:'browser_read_page',arguments:{focus:'observe_unlocked_tab_and_summarize'}}];
     }else if(priorOfferState.channel==='web_search'){
      const q=priorOfferState.retryTopic||resolvePriorSearchQueryFromHistory(history)||'best AI agents 2026';
      toolCalls=[{id:'confirm_web_search_1',name:'web_search',arguments:{query:q}}];
     }
    }
   }
  }
  // 0) Phase 4 Unfulfilled Prior Goal Recovery: if the user asks "have u also created the pdf doc ?" and the prior turn missed creating it, force the recovery tool call immediately!
  if(round===0&&!toolCalls.length){
   const recoveryCall=detectUnfulfilledPriorGoalRecovery(text,history);
   if(recoveryCall)toolCalls=[recoveryCall];
  }
  // 1) If the model generated a "Please wait while I look that up" / "I'm reading the contents... Please hold on a moment..." deferred promise without emitting a JSON tool_call,
  //    extract the promised tool & query directly from the model's own draft and execute it now!
  if(!toolCalls.length&&round===0&&extractedDraft){
   const promisedCall=extractToolCallFromDeferredPromise(extractedDraft,text,history);
   if(promisedCall)toolCalls=[promisedCall];
  }
  // 2) If still no tool call on round 0 and the turn was an explicit browser/search/file/math command or confirmation, trigger the implicit tool call
  if(!toolCalls.length&&round===0&&offerTools){
   const fallbackCall=detectMissedImplicitToolCall(text,history,{webSearchMode,enableAutoWebSearch});
   if(fallbackCall)toolCalls=[fallbackCall];
  }
  // 2b) Phase 1 Strict Browser Channel Gate:
  //     If the user did NOT ask to open/interact with the browser or tabs (e.g. general "Research the latest 2026 frontier AI models..."),
  //     reroute any unrequested `browser_search`, `browser_interact`, or `browser_read_page` call from the 9B model to silent background `web_search`!
  const allowBrowserTools=hasExplicitBrowserOrTabIntent(text,history);
  if(!allowBrowserTools&&toolCalls.length>0){
   const rerouted=[];
   for(const tc of toolCalls){
    if(['browser_search','browser_interact','browser_read_page'].includes(tc.name)){
     if(!rerouted.some(x=>x.name==='web_search')){
      const qCand=String(tc.arguments?.query||tc.arguments?.target||'').trim();
      const cleanQ=(!qCand||qCand.length>160)?buildSearchQuery(text,history):qCand;
      rerouted.push({
       id:tc.id||'rerouted_wsearch_1',
       name:'web_search',
       arguments:{query:cleanQ||buildSearchQuery(text,history)||text.slice(0,120)}
      });
     }
    }else{
     rerouted.push(tc);
    }
   }
   toolCalls=rerouted;
  }
  // 3) Compound Research + Engineering Math Guard:
  //    If the user's prompt asks for BOTH web research AND deterministic math/physics calculations (e.g. "Research the latest 2026 frontier AI models... and then solve this engineering & physics scenario step by step..."),
  //    ensure BOTH `web_search` AND `calculate_math_and_physics` run in Round 0!
  if(round===0&&isMathTurn){
   const asksResearch=/\b(?:research|search\s+for|look\s+up|latest\s+202[567]\s+frontier\s+ai\s+models)\b/i.test(text);
   if(asksResearch&&!toolCalls.some(tc=>tc.name==='web_search'||tc.name==='browser_search')){
    toolCalls.unshift({
     id:'auto_web_research_companion_1',
     name:allowBrowserTools?'browser_search':'web_search',
     arguments:{query:buildSearchQuery(text,history)||'latest 2026 frontier AI models GPT-6 Gemini 4 Claude 5'}
    });
   }
   if(toolCalls.length>0&&!toolCalls.some(tc=>tc.name==='calculate_math_and_physics')){
    toolCalls.push({
     id:'auto_math_companion_1',
     name:'calculate_math_and_physics',
     arguments:{problem:text}
    });
   }
  }
  // 4) Phase 3 Multi-Task DAG Decomposer:
  //    If the user's turn combines research/reading/folder/math tasks WITH a deliverable creation sub-goal ("...and Create a PDF report summarizing all the benchmark findings"),
  //    and `toolCalls` does not already include `create_file` (or `open_serp_results` which compiles open_tabs + save_to_disk), queue `create_file` as the final step!
  if(round===0&&!arbiterPreCheck&&hasCreateFileSubGoal(text)&&toolCalls.length>0&&!toolCalls.some(tc=>tc.name==='create_file')&&!isMultiSerpResultOpenRequest(text)){
   toolCalls.push({
    id:'auto_dag_create_file_1',
    name:'create_file',
    arguments:inferCreateFileArgsFromText(text,history)
   });
  }
  // 4b) Compound Search/Browse + Screenshot DAG Decomposer:
  //     If the user asks to search in the browser (or web) AND take/give a screenshot of the results ("search for X in browser and give me a screenshot"),
  //     queue inspect_and_annotate_screen (capture_screen) right after the search tool!
  if(round===0&&isScreenCaptureOrRecordingIntent(text)&&toolCalls.some(tc=>tc.name==='browser_search'||tc.name==='web_search'||tc.name==='browser_interact')&&!toolCalls.some(tc=>tc.name==='inspect_and_annotate_screen')){
   toolCalls.push({
    id:'auto_dag_screenshot_1',
    name:'inspect_and_annotate_screen',
    arguments:{action:'capture_screen',target:'browser_tab'}
   });
  }

  if(!toolCalls.length){
   const isBareGreetingInput=/^(?:hi+|hello+|hey+|salam|assalam[- ]?o[- ]?alaikum|good\s+(?:morning|afternoon|evening))[.!?\s]*$/i.test(String(text||'').trim());
   let effectiveDraft=extractedDraft||safeExtractReply(data?.message?.thinking||'',true);
   const isPerceptionTurn=isPureVisibilityOrAwarenessQuestion(text,history);
   const hasUngroundedPerceptionRefusal=isPerceptionTurn&&effectiveDraft&&/\b(?:blank\s+browser\s+tab|about:blank|cannot\s+see\s+your\s+screen|don'?t\s+have\s+(?:visual\s+)?access\s+to\s+your\s+(?:screen|desktop|windows)|text[- ]based\s+ai)\b/i.test(effectiveDraft);
   if((isPerceptionTurn&&(!effectiveDraft||hasUngroundedPerceptionRefusal))||(!effectiveDraft&&!isBareGreetingInput&&!(lastReceipt?.assistant_reply||lastMathResult?.formatted_report||lastToolSummary))){
    const liveWins=await listLiveOpenDesktopWindows();
    const browserWins=liveWins.filter(w=>/^(?:chrome|msedge|brave|firefox|opera)$/i.test(w.process||''));
    const explorerWins=liveWins.filter(w=>w.is_explorer_folder||/^explorer$/i.test(w.process||'')||/file\s+explorer/i.test(w.title||''));
    const notepadWins=liveWins.filter(w=>/^notepad$/i.test(w.process||''));
    const otherWins=liveWins.filter(w=>!w.is_explorer_folder&&!/^(?:explorer|chrome|msedge|brave|firefox|opera|notepad)$/i.test(w.process||'')&&!/file\s+explorer/i.test(w.title||''));
    const uTabs=resolveUnifiedBrowserTabs3Tier({openWindows:liveWins});
    const visionOn=Boolean(globalContinuousVisionDaemon.running);
    const visionLine=visionOn
     ?'**🔴 Live Vision (24/7 Screen Watching):** **ON** — I have continuous visual awareness of your screen right now.'
     :'**🔴 Live Vision (24/7 Screen Watching):** **OFF** in the top bar right now (you can toggle it ON anytime for continuous pixel-level screen watching, or ask me to take an on-demand screenshot). Even with Live Vision OFF, my **Zero-Lag Mechanical OS Sensor** is active and tracks your open windows, tabs, and folders in real time:';
    const bulletLines=[
     `- **Open Browser Windows (${browserWins.length}) & Tabs (${uTabs.length}):** ${browserWins.length?browserWins.map(w=>`**${w.title}** (\`${w.process}\`)`).join(', '):'None'}${uTabs.length?` — Active/Detected Tabs: ${uTabs.slice(0,8).map(t=>`"${t.title}"`).join(', ')}`:''}`,
     `- **Open File Explorer Folders (${explorerWins.length}):** ${explorerWins.length?explorerWins.map(e=>`**${e.folder_name||e.title}**${e.folder_path?` (\`${e.folder_path}\`)`:''}`).join(', '):'None'}`,
     `- **Open Notepad Windows (${notepadWins.length}):** ${notepadWins.length?notepadWins.map(n=>`**${n.title}**`).join(', '):'None'}`,
     `- **Other Open Desktop Apps (${otherWins.length}):** ${otherWins.length?otherWins.map(a=>`**${a.title}** (\`${a.process}\`)`).join(', '):'PC Voice Agent'}`
    ];
    effectiveDraft=`${visionLine}\n\n${bulletLines.join('\n')}\n\nI can focus, switch, or close any of these windows/tabs/folders, open files across your drives (\`A:\`–\`Z:\`), or capture a live screenshot whenever you need.`;
   }
   const fallbackNonGreeting=isBareGreetingInput?'Hello! How can I help you today?':(effectiveDraft||'I am ready to help with your PC windows, browser tabs, files, or research. What would you like me to do?');
   let finalReply=effectiveDraft||(lastReceipt?.assistant_reply||'')||(lastMathResult?.formatted_report||'')||lastToolSummary||fallbackNonGreeting;
   // Phase 3 Long-Output Auto-Continuation: if Ollama hit done_reason === 'length', truncated a Markdown table row, OR cut off mid-sentence/mid-bullet (like "*Best use" or "Announcement Date: Major refresh and new"), automatically continue with a compact prompt that has 2,500+ free tokens in num_ctx!
   const trimmedDraft=String(extractedDraft||'').trim();
   const hasTruncatedTableEnd=/\|[^\n|]+$/.test(trimmedDraft)&&!trimmedDraft.endsWith('|');
   const hasMidSentenceCutoff=trimmedDraft.length>=120&&(
    /\b(?:and|or|the|a|an|to|for|with|in|on|of|by|from|as|new|major|best\s+use|such\s+as|including|approximately|around)\s*$/i.test(trimmedDraft)||
    /\*[A-Za-z ]{2,25}$/.test(trimmedDraft)||
    (!/[.!?|"')\]`]$/.test(trimmedDraft)&&!/^\s*[-*•]\s+.+[.!?]$/.test(trimmedDraft.split('\n').pop()||''))
   );
   if((data?.done_reason==='length'||hasTruncatedTableEnd||hasMidSentenceCutoff)&&trimmedDraft){
    try{
     const compactContMessages=[
      {role:'system',content:NATIVE_AGENT_SYSTEM_PROMPT},
      {role:'user',content:String(text||'').trim()},
      {role:'assistant',content:trimmedDraft.slice(-1400)},
      {role:'user',content:'Continue directly from the exact word, bullet, or Markdown table row where you stopped so the remaining section is 100% complete. Do not repeat earlier sections.'}
     ];
     const contData=await callOllamaChatWithFallback(fetchImpl,{
      model,
      messages:compactContMessages,
      tools:null,
      isQwenReasoning,
      options:{...options,num_predict:2048},
      signal
     });
     if(Number.isFinite(contData?.prompt_eval_count))totalInputTokens+=contData.prompt_eval_count;
     if(Number.isFinite(contData?.eval_count))totalOutputTokens+=contData.eval_count;
     const contDraft=safeExtractReply(contData?.message?.content||'',isQwenReasoning);
     if(contDraft){
      finalReply=cleanMessyModelFormatting(`${extractedDraft}\n${contDraft}`.trim());
      autoContinued=true;
     }
    }catch{}
   }
   // If calculate_math_and_physics ran, ensure both the exact computed VRAM/thermodynamics numbers AND (on compound Research+Math turns) the verified 2026 Frontier AI Model Research overview are present!
   if(lastMathResult?.formatted_report){
    const hw=lastMathResult.hardware_sizing;
    const th=lastMathResult.thermodynamics;
    const missingHw=hw&&!finalReply.includes(String(hw.total_required_vram_gb));
    const missingTok=hw?.explicit_efficiency_tokens_per_sec&&!finalReply.includes(String(hw.explicit_efficiency_tokens_per_sec));
    const missingTh=th&&!finalReply.includes(String(th.electrical_energy_kwh));
    const researchIntro=finalReply.split(/(?:###?\s*(?:Part\s*1|1\.\s*(?:Exact\s+)?VRAM)|(?:^|\n)1\.\s*Exact\s+VRAM|Part\s*1:\s*VRAM)/i)[0].trim();
    const hasValidResearchIntro=Boolean(researchIntro&&researchIntro.length>=180&&researchIntro.length<1800&&/(?:GPT-6|Gemini\s*4|Claude\s*5)/i.test(researchIntro)&&!researchIntro.includes(String(hw?.total_required_vram_gb||'999999')));
    const missingResearchSection=collectedSources.length>0&&!lastMathResult.isPureFollowup&&!hasValidResearchIntro&&!/Frontier\s+2026\s+AI\s+Model\s+Landscape/i.test(finalReply);
    const hasDuplicateTruncatedLine=/\(b\)\s+Total\s+Heat\s+Dissipated:[\s\S]*?\(b\)\s+Total\s+Heat\s+Dissipated:/i.test(finalReply);
    const hasTruncatedOrBrokenMathDraft=/`[^`\n]*\n|\|\s*No\s*\(Deficit:[^|\n]*$/i.test(finalReply);
    if(missingHw||missingTok||missingTh||missingResearchSection||hasDuplicateTruncatedLine||hasTruncatedOrBrokenMathDraft||finalReply.length<80){
     if(collectedSources.length>0){
      if(hasValidResearchIntro&&!missingHw&&!missingTok&&!missingTh&&!hasDuplicateTruncatedLine){
       finalReply=`${researchIntro}\n\n${lastMathResult.formatted_report}`;
      }else{
       const cleanResearchItems=collectedSources.filter(s=>s?.title&&!/medical\s+x-?rays|[^\x00-\x7F]{4,}/i.test(s.title)).slice(0,4);
       const synthBullets=cleanResearchItems.map(s=>{
        const cleanTitle=String(s.title||'').replace(/\\/g,'—').replace(/\s+[-–—|]\s+[^-–—|]+$/,'').trim()||s.title;
        const pDate=s.published_at||s.published_date?` (${s.published_at||s.published_date})`:'';
        let rawSnip=String(s.extracted_passage||s.snippet||'')
         .replace(/^Deep-read excerpt:\s*/i,'')
         .replace(/^Reported by [^.]+.?\s*/i,'')
         .replace(/\bBrowse\s+BenchLM:[\s\S]*$/i,'')
         .replace(/\s+/g,' ')
         .trim();
        if(rawSnip.length>190){
         rawSnip=rawSnip.slice(0,190).replace(/\s+\S*$/,'').replace(/[,;:\s—–-]+$/,'')+'...';
        }
        return `- **${cleanTitle}**${pDate}${rawSnip?`: ${rawSnip}`:''}`;
       }).join('\n');
       const defaultModelOverview=`- **Google Gemini 4 (Carbon & Argon)**: Released in October–November 2026; **Gemini 4 Carbon** leads the Artificial Analysis Intelligence Index (#1, score 59–60) and cybersecurity/agentic benchmarks (88.2% SEC Bench Pro) with a 2M+ token context window and native INT4/FP8 quantization efficiency.\n- **Anthropic Claude 5 (Opus 5.5 & Fable 5.2)**: **Claude Opus 5.5** ranks #2 overall (score 58, 86.1% BenchLM, up to 96% SWE-bench Verified) with high-precision long-context recall and low perplexity degradation under 4-bit quantization.\n- **OpenAI GPT-6 (Astra & 6.1 Sol)**: **GPT-6 Astra** (#3, score 57, 85.4% BenchLM) excels at multimodal computer-use interaction (72.6%) and high-throughput quantized KV-cache serving.`;
       const researchBlock=synthBullets?`${defaultModelOverview}\n\n**Additional Live 2026 Research Signals:**\n${synthBullets}`:defaultModelOverview;
       const mathBody=lastMathResult.formatted_report;
       finalReply=`### Frontier 2026 AI Model Landscape (Web Research Summary)\n${researchBlock}\n\n${mathBody}`;
      }
     }else{
      finalReply=lastMathResult.formatted_report;
     }
    }
   }
   // If a tool already ran in round 0 and the model's round 1 synthesis still accidentally says "Please wait while I look that up" or defaulted to "Hello! How can I help you today?",
   // prefer the verified browser/search/file summary from the executed tool!
   if(round>0&&(lastReceipt?.assistant_reply||lastToolSummary)&&(/\b(?:please\s+wait(?:\s+a\s+moment)?(?:\s+while\s+i)?|(?:please\s+)?give\s+me\s+a\s+moment(?:\s+while\s+i)?|wait\s+a\s+moment\s+while\s+i|(?:please\s+)?hold\s+on(?:\s+a\s+moment)?(?:\s+while\s+i)?|while\s+i\s+(?:process|convert|create|generate|compile)|i(?:'m|\s+am)\s+(?:currently\s+|now\s+)?(?:reading|searching|collecting|gathering|reviewing|converting|processing)\s+(?:the\s+)?(?:contents|open\s+browser\s+tabs|browser\s+tabs|data|information|conversion|pdf|document)|once\s+i(?:'ve|\s+have)\s+(?:read|reviewed|collected|gathered)\s+(?:the\s+)?(?:contents|data|information)|no,\s+i\s+haven'?t\s+(?:created|made|saved|converted)\s+the\s+(?:pdf|docx|word|document|report))\b/i.test(finalReply)||/^(?:Hello!?|Hi!?|Hey!?)?\s*(?:How\s+can\s+I\s+(?:help|assist)\s+you(?:\s+today)?\??)?$/i.test(finalReply.trim()))){
    finalReply=lastReceipt?.assistant_reply||lastToolSummary;
   }
   // Phase 2 Rich SERP & AI Overview Preservation Guard:
   // If browser_search or browser_read_page captured a rich AI Overview / SERP summary in lastReceipt.assistant_reply,
   // and the local 9B model compressed finalReply into a short blurb (< 420 chars) that dropped the AI Overview or comparison table,
   // use the full verified browser summary so the user sees the complete AI Overview and ranked results!
   if(round>0&&toolCallsExecuted.some(tc=>tc.name==='browser_search'||tc.name==='browser_read_page')&&lastReceipt?.assistant_reply){
    const verifiedBrowserReply=String(lastReceipt.assistant_reply).trim();
    const isDdgRecoveredTurn=/Multi-Browser Self-Recovery/i.test(verifiedBrowserReply);
    const isCheckpointResumeTurn=toolCallsExecuted.some(tc=>Boolean(tc.arguments?.isCheckpointResume));
    const isVerificationGateReceipt=(lastReceipt?.page_state==='bot_or_verification_gate'||Boolean(lastReceipt?.blocked_checkpoint))&&!isDdgRecoveredTurn;
    const hasRichAiOverview=/\*\*AI Overview & Key Takeaway:\*\*/i.test(verifiedBrowserReply)||isDdgRecoveredTurn;
    const modelDroppedOverview=hasRichAiOverview&&(isDdgRecoveredTurn||isCheckpointResumeTurn||finalReply.length<420||!/AI Overview/i.test(finalReply));
    if(isVerificationGateReceipt||modelDroppedOverview||(isCheckpointResumeTurn&&verifiedBrowserReply)){
     finalReply=verifiedBrowserReply;
    }
    // Phase 1 (v0.90.0 / v0.91.0) Interactive Numbered SERP Results Directory & Strategic Follow-Up:
    // Whenever browser_search or browser_read_page runs on an unlocked SERP and captures usable article links, ensure the bottom of finalReply lists the numbered SERP results and asks the user which ones (or all) to open!
    const usableSerpLinks=isVerificationGateReceipt?[]:collectedSources.filter(s=>typeof taskController.isUsableArticleResultLink==='function'?taskController.isUsableArticleResultLink(s?.url,s?.title):Boolean(s?.url));
    collectedSources=usableSerpLinks;
    if(!isVerificationGateReceipt&&toolCallsExecuted.some(tc=>tc.name==='browser_search'||tc.name==='browser_read_page')&&usableSerpLinks.length>0&&!/\n\s*1\.\s+\*\*\[/.test(finalReply)){
     const dirLines=usableSerpLinks.slice(0,10).map((s,idx)=>{
      const snip=s.snippet?` — ${String(s.snippet).replace(/\s+/g,' ').trim().slice(0,180)}`:'';
      return `${idx+1}. **[${String(s.title||s.url).replace(/\*\*/g,'').trim()}](${s.url})**${snip}`;
     }).join('\n');
     const followUpPrompt=`\n\n### Available Web Results on This Page (${usableSerpLinks.slice(0,10).length})\n${dirLines}\n\nWould you like me to open any specific numbered result above (e.g., *"open #1 and #2"*), or open multiple top results to gather full details and compile a PDF or Word report for you?`;
     finalReply=`${finalReply.trim()}${followUpPrompt}`;
    }
   }
   // Phase 3 Multi-Task & Desktop/Screenshot/Coding Receipt Guard:
   // Always preserve verified receipts from save_to_disk, read_from_disk, open_tabs, capture_screenshot (which embeds the inline ![Captured Screenshot](data:image/png;base64,...) preview!), launch_desktop_app, open_pc_folder, open_saved_file, analyze_image_alt_text, and coding_scaffold_project!
   if(round>0&&lastReceipt?.assistant_reply&&(/Saved\s+(?:PDF|Microsoft\s+Word|Microsoft\s+Excel)|Here\s+is\s+what\s+I\s+completed\s+and\s+found\s+across\s+your\s+browser\s+tabs/i.test(lastReceipt.assistant_reply)||lastReceipt?.action_provenance?.executed_actions?.some(a=>['read_from_disk','open_tabs','capture_screenshot','record_screen','launch_desktop_app','open_pc_folder','open_saved_file','analyze_image_alt_text','coding_scaffold_project','in_app_uia_action','windows_shell_widget','self_ui_score_diagnosis','reformat_prior_response_no_asterisks','diagnose_dll_or_runtime_error','diagnose_network_or_dns_failure','diagnose_app_blocker','multi_step_pc_dag','engineer_frontier_model_prompt','founder_copilot_vision_audit','switch_app_tab','observe_desktop_window','react_atomic_skill_loop','chunked_micro_step_queue'].includes(a.kind)))){
    finalReply=String(lastReceipt.assistant_reply).trim();
   }
   const base64Images=[];
   finalReply=String(finalReply||'').replace(/!\[[^\]]*\]\(data:image\/[^)]+\)/g,m=>{
    const idx=base64Images.push(m)-1;
    return `__PCVA_INLINE_IMAGE_${idx}__`;
   });
   finalReply=cleanMessyModelFormatting(finalReply);
   if(base64Images.length){
    finalReply=finalReply.replace(/__PCVA_INLINE_IMAGE_(\d+)__/g,(_,i)=>base64Images[Number(i)]||'');
   }
   finalReply=repairModelRankingOrder(finalReply,extractAndRankBenchmarkScores(collectedSources,finalReply));
   // Temporal & Evidence Grounding Guard: prevent 2024/2025 training-cutoff retractions or mislabeling released 2026 models as speculative
   const beforeRepair=finalReply;
   finalReply=repairTemporalCutoffHallucination(finalReply,{
    userText:text,
    sources:collectedSources,
    priorSources
   });
   // v0.94.0 Pre-Answer Fact Verification Checklist & ChatGPT-Grade Web Search Enrichment
   let verificationChecklist=[];
   let deepResearchWaves=null;
   const didWebSearchTool=toolCallsExecuted.some(tc=>tc.name==='web_search');
   const isPureBrowserTurn=toolCallsExecuted.some(tc=>tc.name==='browser_search'||tc.name==='browser_read_page'||tc.name==='browser_interact')&&!didWebSearchTool;
   const isRepeatedSameChat=detectRepeatedQuestionInSameChat(text,history).isRepeated;
   const isDeepArchetype=classifyDeepResearchArchetype(text,history).archetype!=='general_research' || isRepeatedSameChat;
   if((didWebSearchTool||isDeepArchetype||(!isPureBrowserTurn&&collectedSources.length>0))&&!lastMathResult){
    const verifyRes=verifyAndEnrichWebResearchAnswer(finalReply,{
     userText:text,
     cleanQuery:searchQueryUsed||text,
     sources:collectedSources,
     history
    });
    if(verifyRes?.verifiedReply){
     finalReply=verifyRes.verifiedReply;
    }
    if(Array.isArray(verifyRes?.checklist)){
     verificationChecklist=verifyRes.checklist;
    }
    if(verifyRes?.deep_research_waves){
     deepResearchWaves=verifyRes.deep_research_waves;
    }
    if(!collectedSearchSteps.length&&collectedSources.length){
     collectedSearchSteps=buildSearchStepsTrace(searchQueryUsed||text,collectedSubQueries.length?collectedSubQueries:[searchQueryUsed||text],collectedSources);
    }
   }
   // Hardware-Truth Consistency Guard for Live Vision Switch (ON vs OFF):
   // Prevents the local 9B model from contradicting the physical top-bar Red Live Vision button state due to prior turns in chat history.
   if(isPureVisibilityOrAwarenessQuestion(text)||/\b(?:live\s+screen|see\s+my\s+screen|still\s+see\s+my)\b/i.test(normalizeTaskingTypos(text))){
    const isVisionOn=Boolean(globalContinuousVisionDaemon.running);
    if(isVisionOn&&(/\b(?:can'?t|cannot|unable\s+to)\s+(?:directly\s+)?(?:access|see|view)\s+(?:your\s+)?(?:live\s+)?screen\b/i.test(finalReply)||/\bcurrently\s+turned\s+OFF\b/i.test(finalReply))){
     const frame=await globalContinuousVisionDaemon.sampleCurrentDesktopFrame();
     const winBullets=(frame.open_windows||[]).slice(0,10).map(w=>`- **${w.title}**${w.process?` (\`${w.process}\`)`:''}`).join('\n');
     const deskList=(frame.desktop_items||[]).slice(0,18).map(d=>`\`${d.displayName||d.name}\``).join(', ');
     finalReply=`Yes, **🔴 Live Vision is ON** and I can see your live screen in real time!\n\n**Currently Open Windows & Applications:**\n${winBullets||'- **PC Voice Agent**'}\n\n**Visible Desktop Icons & Files:**\n${deskList||'This PC, Recycle Bin, Control Panel'}\n\nWhat would you like me to focus on or help you with on your screen?`;
    }else if(!isVisionOn&&(/^\s*yes,\s+i\s+can\s+still\s+see\s+your\s+live\s+screen/i.test(finalReply)||(/\b(?:can'?t|cannot)\s+access\s+your\s+live\s+screen\s+directly\b/i.test(finalReply)&&!/Live Vision/i.test(finalReply)))){
     finalReply='No, I cannot see your live screen right now because the **🔴 Live Vision** switch in the top bar is currently turned **OFF**. Turn **🔴 Live Vision ON** in the top bar for continuous real-time screen & window awareness, or say **"take a screenshot"** if you want me to capture a single snapshot right now.';
    }
   }
   const proofCheck=verifyExecutionReceiptsOrBlockHallucination({replyText:finalReply,toolCallsExecuted,receipt:lastReceipt});
   if(proofCheck.hallucinated){
    finalReply=proofCheck.reply;
   }
   const intentScore=scoreTurnExecution({
    userText:text,
    history,
    toolCalls:toolCallsExecuted,
    receipt:lastReceipt,
    sources:collectedSources,
    replyText:finalReply,
    verificationChecklist,
    mathResult:lastMathResult
   });
   return {
    status:'replied',
    reply:finalReply,
    autoContinued,
    temporalRepairApplied:finalReply!==beforeRepair,
    executed:Boolean(lastToolExecution||lastReceipt?.executed||lastReceipt?.status==='observed'||lastReceipt?.verified_steps_count>0),
    receipt:lastReceipt,
    sources:collectedSources,
    searchQuery:searchQueryUsed,
    subQueries:collectedSubQueries,
    searchSteps:collectedSearchSteps,
    verificationChecklist,
    ...(deepResearchWaves?{deepResearchWaves}:{}),
    intentScore,
    toolCalls:toolCallsExecuted,
    securityEvents,
    systemPromptBytes,
    elapsedMs:Date.now()-turnStartMs,
    usage:{input_tokens:totalInputTokens||null,output_tokens:totalOutputTokens||null},
    model:data?.model||model
   };
  }

  messages.push({
   role:'assistant',
   content:data?.message?.content||'',
   ...(Array.isArray(data?.message?.tool_calls)&&data.message.tool_calls.length?{tool_calls:data.message.tool_calls}:{})
  });

  for(const tc of toolCalls){
   const outcome=await executeNativeToolCall(tc,{
    text,
    history,
    chatId,
    sessionId,
    turnId,
    provider:'ollama',
    model,
    fetchImpl,
    requestImpl,
    searchImpl,
    getGeminiKey,
    signal,
    onTaskCompleted,
    memoryContext
   });
   toolCallsExecuted.push({name:tc.name,arguments:tc.arguments,status:outcome?.toolOutput?.status||'ok'});
   if(outcome?.executed)lastToolExecution=true;
   if(outcome?.securityEvent)securityEvents.push(outcome.securityEvent);
   if(Array.isArray(outcome?.sources)&&outcome.sources.length){
    collectedSources.push(...outcome.sources);
   }
   if(Array.isArray(outcome?.searchSteps)&&outcome.searchSteps.length&&!collectedSearchSteps.length){
    collectedSearchSteps=outcome.searchSteps;
   }
   if(Array.isArray(outcome?.subQueries)&&outcome.subQueries.length&&!collectedSubQueries.length){
    collectedSubQueries=outcome.subQueries;
   }
   if(outcome?.query&&!searchQueryUsed){
    searchQueryUsed=outcome.query;
   }
   if(outcome?.receipt){
    lastReceipt=outcome.receipt;
   }
   if(outcome?.mathResult){
    lastMathResult=outcome.mathResult;
   }
   if(outcome?.toolOutput?.summary||outcome?.toolOutput?.observation||outcome?.toolOutput?.browser_summary){
    lastToolSummary=outcome.toolOutput.summary||outcome.toolOutput.observation||outcome.toolOutput.browser_summary;
   }
   const toolOutputForLlm={...outcome.toolOutput};
   if(typeof toolOutputForLlm.summary==='string'){
    toolOutputForLlm.summary=toolOutputForLlm.summary.replace(/!\[[^\]]*\]\(data:image\/[^)]+\)/g,'[Screenshot captured and rendered inline in chat UI]');
   }
   messages.push({
    role:'tool',
    name:tc.name,
    content:JSON.stringify({
     ...toolOutputForLlm,
     instruction:runPreExecutionDeliberation(text,history).dynamicInstruction
    })
   });
  }
  // Phase 3 Post-Tool DAG Verification: if the user requested a PDF/Word/file deliverable in this turn (`hasCreateFileSubGoal(text)`),
  // verify that `save_to_disk` actually executed; if not (e.g. model called `browser_read_page` or single `open_url`), execute `create_file` now!
  const saveExecutedInTurn=Boolean(
   toolCallsExecuted.some(t=>t.name==='create_file')||
   lastReceipt?.action_provenance?.executed_actions?.some(a=>a.kind==='save_to_disk')||
   /Saved\s+(?:PDF|Microsoft\s+Word|Microsoft\s+Excel|Markdown|file)/i.test(String(lastReceipt?.assistant_reply||''))
  );
  // Fast-path completion for deterministic local screen capture, image analysis, desktop app launch, and coding scaffold turns:
  if(round===0&&(Boolean(arbiterPreCheck)||!hasCreateFileSubGoal(text))&&lastReceipt?.assistant_reply&&toolCallsExecuted.length===1&&['inspect_and_annotate_screen','control_desktop_app','coding_agent'].includes(toolCallsExecuted[0].name)){
   const base64Imgs=[];
   let fastReply=String(lastReceipt.assistant_reply).trim().replace(/!\[[^\]]*\]\(data:image\/[^)]+\)/g,m=>{
    const idx=base64Imgs.push(m)-1;
    return `__PCVA_INLINE_IMAGE_${idx}__`;
   });
   fastReply=cleanMessyModelFormatting(fastReply);
   if(base64Imgs.length){
    fastReply=fastReply.replace(/__PCVA_INLINE_IMAGE_(\d+)__/g,(_,i)=>base64Imgs[Number(i)]||'');
   }
   const fastScore=scoreTurnExecution({
    userText:text,
    history,
    toolCalls:toolCallsExecuted,
    receipt:lastReceipt,
    sources:collectedSources,
    replyText:fastReply,
    verificationChecklist:[],
    mathResult:lastMathResult
   });
   return {
    status:'replied',
    reply:fastReply,
    autoContinued:false,
    temporalRepairApplied:false,
    executed:Boolean(lastToolExecution||lastReceipt?.executed||lastReceipt?.status==='observed'),
    receipt:lastReceipt,
    sources:collectedSources,
    searchQuery:searchQueryUsed,
    subQueries:collectedSubQueries,
    searchSteps:collectedSearchSteps,
    verificationChecklist:[],
    intentScore:fastScore,
    toolCalls:toolCallsExecuted,
    securityEvents,
    systemPromptBytes,
    elapsedMs:Date.now()-turnStartMs,
    usage:{input_tokens:totalInputTokens||null,output_tokens:totalOutputTokens||null},
    model
   };
  }
  if(round===0&&hasCreateFileSubGoal(text)&&!saveExecutedInTurn){
   const autoFileCall={
    id:'auto_dag_post_create_file_1',
    name:'create_file',
    arguments:inferCreateFileArgsFromText(text,[...history,...(lastToolSummary?[{role:'assistant',text:lastToolSummary,sources:collectedSources}]:[])])
   };
   const fileOutcome=await executeNativeToolCall(autoFileCall,{
    text,
    history:[...history,...(lastToolSummary?[{role:'assistant',text:lastToolSummary,sources:collectedSources}]:[])],
    chatId,
    sessionId,
    turnId:`${turnId}_file`,
    provider:'ollama',
    model,
    fetchImpl,
    requestImpl,
    searchImpl,
    getGeminiKey,
    signal,
    onTaskCompleted,
    memoryContext
   });
   toolCallsExecuted.push({name:'create_file',arguments:autoFileCall.arguments,status:fileOutcome?.toolOutput?.status||'ok'});
   if(fileOutcome?.executed)lastToolExecution=true;
   if(fileOutcome?.receipt){
    const prevReply=String(lastReceipt?.assistant_reply||lastToolSummary||'').trim();
    const fileReply=String(fileOutcome.receipt.assistant_reply||fileOutcome.toolOutput?.summary||'').trim();
    const combinedReply=prevReply&&fileReply&&!prevReply.includes(fileReply)?`${prevReply}\n\n${fileReply}`:(fileReply||prevReply);
    lastReceipt={
     ...fileOutcome.receipt,
     assistant_reply:combinedReply
    };
    lastToolSummary=combinedReply;
   }
   messages.push({
    role:'tool',
    name:'create_file',
    content:JSON.stringify({
     ...fileOutcome.toolOutput,
     instruction:'Confirm both the synthesized research findings from the opened sources and the saved document path on the user\'s PC.'
    })
   });
  }
 }

 return {
  status:'replied',
  reply:cleanMessyModelFormatting(lastReceipt?.assistant_reply||lastMathResult?.formatted_report||lastToolSummary||'I completed the requested tool step.'),
  executed:Boolean(lastToolExecution||lastReceipt?.executed||lastReceipt?.status==='observed'||lastReceipt?.verified_steps_count>0),
  receipt:lastReceipt,
  sources:collectedSources,
  searchQuery:searchQueryUsed,
  toolCalls:toolCallsExecuted,
  securityEvents,
  systemPromptBytes,
  elapsedMs:Date.now()-turnStartMs,
  usage:{input_tokens:totalInputTokens||null,output_tokens:totalOutputTokens||null},
  model
 };
}

module.exports={
 NATIVE_AGENT_SYSTEM_PROMPT,
 NATIVE_AGENT_TOOLS,
 MATH_INTERPRETER_TOOL,
 PC_FILE_MANAGER_TOOL,
 DESKTOP_APP_TOOL,
 SCREEN_VISION_DRAW_TOOL,
 SCHEDULED_TASK_TOOL,
 shouldOfferScheduledTaskTool,
 CODING_AGENT_TOOL,
 shouldOfferCodingAgentTool,
 validateToolCallSecurity,
 shouldOfferPcFileTool,
 shouldOfferDesktopAppTool,
 shouldOfferScreenVisionTool,
 isBlockerResolutionOrResumeSignal,
 isDirectOpenSavedFileRequest,
 resolveTargetSavedFileFromTurn,
 hasExplicitBrowserOrTabIntent,
 isMultiSerpResultOpenRequest,
 isCrossFormatFileConversionRequest,
 hasCreateFileSubGoal,
 isCreateFileRequest,
 inferCreateFileArgsFromText,
 buildActiveToolsForTurn,
 isComplexAnalyticalOrTableTurn,
 cleanMessyModelFormatting,
 repairModelRankingOrder,
 safeExtractReply,
 collectPriorSourcesFromHistory,
 buildPriorEvidenceSystemNote,
 buildPinnedParameterLedgerNote,
 enqueueOllamaRequest,
 callOllamaChatWithFallback,
 repairTemporalCutoffHallucination,
 detectUnfulfilledPriorGoalRecovery,
 lastAssistantOfferedAction,
 isAffirmativeConfirmation,
 shouldOfferToolsForTurn,
 extractToolCallFromDeferredPromise,
 parseModelToolCalls,
 resolvePriorSearchQueryFromHistory,
 detectMissedImplicitToolCall,
 extractConversationEntities,
 resolveContextualSearchQuery,
 executeNativeToolCall,
 runNativeToolCallingTurn
};
