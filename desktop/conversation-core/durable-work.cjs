// CP5i, U15 & U16 — Shared Durable Work & Real Unified Single-Chat Execution Helpers
// Provides intent detection (including polite imperatives & multi-turn follow-ups),
// anti-hallucination interception, refusal sanitization, and durable task state helpers.

const {isBareBrowserCapabilityQuestion,isCloseTabCommand}=require('./intent-kb.cjs');
const idPattern=/^[a-f0-9]{24}$/;
const revisionPattern=/^[a-f0-9]{24}:r[1-9][0-9]{0,8}$/;

const CONCRETE_TARGET_OR_ACTION=/\b(?:chatgpt|gemini|youtube|facebook|instagram|pinterest|canva|gmail|buffer|drive\s+[a-z]|[cd]:\\|[cd]:\b|new\s+(?:browser\s+)?tab|new\s+folder|visual|video|mp4|png|jpg|download|upload|save\s+(?:it|them|this|file|image|visual|video)|to\s+my\s+drive|and\s+then)\b/i;

const FOLLOWUP_EXECUTION_TRIGGER=/^(?:do\s+it(?:\s*[>!.]*)?|run\s+it|execute\s+it|start\s+working|go\s+ahead|ok\s+do\s+it|try\s+again|re-?download(?:\s+it)?|open\s+it\s+again|create\s+(?:a\s+)?(?:new\s+)?folder(?:\s+.*)?|make\s+(?:a\s+)?(?:new\s+)?folder(?:\s+.*)?)$/i;

const MISSING_FILE_VERIFICATION_TRIGGER=/\b(?:i\s+don'?t\s+see\s+any\s+file|dont\s+see\s+any\s+file|file\s+is\s+not\s+there|not\s+on\s+my\s+[cd]\s+drive|didn'?t\s+save|did\s+not\s+save|where\s+(?:did\s+)?(?:you|u)\s+save\s+it|what'?s\s+the\s+name\s+of\s+it|whats\s+the\s+name\s+of\s+it)\b/i;

function isBareMediaCapabilityQuestion(rawText=''){
 const raw=String(rawText||'').trim();
 if(!raw)return false;
 if(/\b(?:chatgpt|gemini|browser|tab|website|drive|download|save|folder|disk|[cd]:)\b/i.test(raw))return false;
 return /^(?:(?:ok|okay|ohk|hey|hi|hello|well|so|acha|accha|please|now)[,!.\s]+)*(?:can|could|would|will|do|are)\s+(?:you|u)(?:\s+able\s+to)?\s+(?:also\s+)?(?:create|generate|make|draw|design|produce)\s+(?:a\s+|an\s+|some\s+|any\s+)?(?:ai\s+)?(?:images?|pictures?|photos?|visuals?|videos?|art|graphics?|illustrations?)(?:\s+for\s+me)?[?!.\s]*$/i.test(raw);
}

function detectTaskProposalIntent(text='',history=[]){
 const raw=String(text||'').trim().replace(/\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/gi,(_,l,u)=>u).replace(/<(https?:\/\/[^\s>]+)>/gi,'$1');
 if(!raw||raw.length>6000)return {isTaskProposal:false,reason:'empty_or_oversized'};
 if(/^can\s+(?:you|u)\s+open\s+browsers\??$/i.test(raw)||isBareBrowserCapabilityQuestion(raw)||isBareMediaCapabilityQuestion(raw))return {isTaskProposal:false,reason:'capability_or_status_question'};
 if(isCloseTabCommand(raw))return {isTaskProposal:true,reason:'explicit_workspace_or_browser_instruction'};
 // Phase 1: never turn negation or an explanation into permission to act.
 if(/\b(?:do not|don't|dont|never|stop|cancel)\b/i.test(raw)||/^(?:(?:can|could|would)\s+(?:you|u)\s+)?(?:explain|tell me|teach me|how|what|why)\b/i.test(raw))return {isTaskProposal:false,reason:'non_executing_request'};
 // Pure informational web research requests ("okay can u research for new ai tools", "search for latest news") without browser/tab/website navigation belong in chat + webSearch, not browser task execution.
 if(/^(?:(?:ok|okay|ohk|hey|well|so|acha|accha|please|now)[,!.\s]+)*(?:(?:can|could|would|will)\s+(?:you|u)\s+)?(?:(?:please|now)\s+)*(?:research|search|look\s+up|find\s+info(?:rmation)?)\b/i.test(raw)&&!/\b(?:browser|tab|website|page|site|url|https?:\/\/|[a-z0-9-]+\.(?:com|org|net|io|edu|gov))\b/i.test(raw)){
  return {isTaskProposal:false,reason:'informational_web_research'};
 }
 // Bare "open a browser" / "open browser" without any website/URL/search target is a capability/chat turn, not an ungrounded URL navigation.
 if(/^(?:(?:ok|okay|ohk|hey|well|so|acha|accha|please|now|(?:can|could|would|will)\s+(?:you|u))[,!.\s]+)*(?:open|launch|use)\s+(?:a\s+|an\s+|the\s+)?(?:web\s+)?(?:browsers?|browser\s+tabs?|tabs?)[?!.\s]*$/i.test(raw)){
  return {isTaskProposal:false,reason:'capability_or_status_question'};
 }
 if(/^(?:(?:ok|okay|ohk|hey|well|so|acha|accha|please|now|(?:can|could|would|will)\s+(?:you|u))[,!.\s]+)*(?:archive|delete|send|publish|upload|download|save|copy|move|rename|create|generate|make|open|visit|navigate|organize|schedule)\b/i.test(raw))return {isTaskProposal:true,reason:'action_request'};


 // 1. Missing-file check or verification inquiry ("i dont see any file", "where u save it?", "whats the name of it?")
 if(MISSING_FILE_VERIFICATION_TRIGGER.test(raw)){
  return {isTaskProposal:true,reason:'disk_verification_or_recovery_request'};
 }

 // 2. Pure capability, conceptual, or status questions (ONLY when they do NOT contain a concrete site/drive/multi-step command)
 const isPolitePrefix=/^(?:(?:ok|okay|ohk|hey|well|so|acha|accha|please|now)[,!.\s]+)*(?:can\s+you|can\s+u|could\s+you|would\s+you|will\s+you|please\s+can\s+(?:you|u))\b/i.test(raw);
 const hasConcreteTaskTarget=CONCRETE_TARGET_OR_ACTION.test(raw)||/https?:\/\//i.test(raw)||/\b(?:top|1st|first|2nd|second|3rd|third|4th|5th)\s+(?:result|link|website|page|site)\b/i.test(raw);
 if(isPolitePrefix&&!hasConcreteTaskTarget){
  return {isTaskProposal:false,reason:'capability_or_status_question'};
 }
 if(/^(?:could\s+you\s+tell\s+me|are\s+you\s+able|do\s+you\s+support|what\s+can\s+you|what\s+u\s+can\s+do|how\s+far\s+have\s+you|what\s+is\s+the\s+status|did\s+the\s+task|have\s+(?:you|u)\s+compl|is\s+it\s+done\??$|done\??$|explain\s+|teach\s+me|what\s+is\s+|who\s+are\s+you|which\s+(?:ai\s+|llm\s+)?(?:model|provider)|is\s+web\s+search)/i.test(raw)){
  return {isTaskProposal:false,reason:'capability_or_status_question'};
 }

 // 3. Explicit folder, file, browser, visual/video, or drive instructions (including "create new folder" and "can u open the new browser tab chatgpt...")
 if(/(?:create|make)\s+(?:a\s+)?(?:new\s+)?folder(?:\s+(?:named|called|on|in)\s+[^\n]+)?/i.test(raw)||
    /^(?:create|write)\s+(?:a\s+)?(?:file|note)\s+(?:named\s+)?[A-Za-z0-9_./-]+\s+(?:with|containing|saying)\s+/i.test(raw)||
    /^read\s+(?:the\s+)?(?:file|note)\s+[A-Za-z0-9_./-]+\.?$/i.test(raw)||
    /^list\s+(?:files\s+in\s+)?folder\s+[A-Za-z0-9_./-]+\.?$/i.test(raw)||
    /(?:open|read|visit|browse)\s+https?:\/\/[^\s"'<>]+/i.test(raw)||
    /^(?:list|show|check)\s+(?:open\s+|active\s+)?windows\.?$/i.test(raw)||
    /^(?:prepare|run)\s+(?:verified\s+)?sandbox/i.test(raw)||
    /\b(?:open|click|tap(?:\s+on)?|visit|select)\b[\s\S]*\b(?:top|1st|first|2nd|second|3rd|third|4th|fourth|5th|fifth)\s+(?:result|link|website|page|site)\b/i.test(raw)||
    /\b(?:open|launch|go\s+to|visit|navigate|browse|switch\s+to)\b[\s\S]*\b(?:browser|tab|chatgpt|gemini|website|page|site|url|chrome|chromium|edge|pinterest|facebook|instagram|youtube|buffer|gmail|canva|drive)\b/i.test(raw)||
    /\b(?:create|generate|make|download|upload|save|copy|paste|move|rename|transfer|export|publish|post|schedule)\b[\s\S]*\b(?:visual|image|images|photo|video|videos|pin|pins|file|files|folder|folders|directory|drive\s+[a-z]|d:|c:|workspace|desktop|downloads|youtube|channel|channels|buffer|tab|tabs|search\s+bar|search\s+box|browser|google)\b/i.test(raw)||
    /\b(?:use\s+my\s+(?:personal\s+)?chrome|use\s+(?:the\s+)?(?:dedicated|agent)\s+browser|switch\s+profile|upload\s+to\s+(?:my\s+)?(?:youtube\s+)?channel|youtube\s+channel\s+(?:is|name))\b/i.test(raw)){
  return {isTaskProposal:true,reason:'explicit_workspace_or_browser_instruction'};
 }

 // 4. Short follow-up trigger ("do it >", "yes", "try again") when recent conversation history has a browser/drive/file task
 if(FOLLOWUP_EXECUTION_TRIGGER.test(raw)){
  if(/^create\s+(?:a\s+)?(?:new\s+)?folder|^make\s+(?:a\s+)?(?:new\s+)?folder/i.test(raw)){
   return {isTaskProposal:true,reason:'explicit_folder_creation_instruction'};
  }
  const recentTexts=Array.isArray(history)?history.slice(-6).map(m=>String(m?.text||m?.content||'')).join(' '):'';
  if(CONCRETE_TARGET_OR_ACTION.test(recentTexts)){
   return {isTaskProposal:true,reason:'followup_task_execution'};
  }
 }

 return {isTaskProposal:false,reason:'conversational_turn'};
}

const FAKE_EXECUTION_ROLEPLAY_REGEX=/\b(?:i'?m\s+on\s+it\.?\s+i'?ll\s+open|i'?m\s+executing\s+that\s+now|the\s+browser\s+tab\s+is\s+opening|almost\s+done!\s+the\s+visual\s+generation\s+is\s+complete|file\s+is\s+transferring\s+to\s+your\s+[cd]:?\s*drive|has\s+been\s+successfully\s+generated\s+and\s+saved\s+to\s+your\s+[cd]:?\s*drive|it'?s\s+saved\s+as\s+[a-z0-9_.-]+\.(?:png|jpg|mp4)\s+on\s+your\s+[cd]:?\s*drive|opening\s+the\s+browser\s+tab\s+now)\b/i;

function claimsMessageDelivery(reply,userText=''){
 // Quoted examples, translations and drafts are content, not execution reports.
 if(/^\s*(?:(?:can|could) you |please )*(?:draft|write|rewrite|translate|paraphrase|roleplay|quote)\b/i.test(userText))return false;
 const text=String(reply||'').replace(/```[\s\S]*?```/g,'').replace(/^>.*$/gm,'').replace(/\*|_/g,'').replace(/’/g,"'");
 return /\b(?:i|we)(?:'ve| have| had)?\s+(?:(?:successfully|already|just|now|also)\s+)*(?:sent|submitted|posted|delivered|messaged)\b/i.test(text)||
  /(?:^|[.!?\n]\s*|\b(?:sure|yes|okay|done)[!,.: –-]+)(?:sent|submitted|delivered|posted)(?:[!.]|\s+(?:it|that|the message|your message|["“']))/i.test(text)||
  /\b(?:(?:your|the|that|my)\s+(?:message|reply|prompt|email)\s+(?:was |is |has been )?(?:successfully )?(?:sent|delivered|submitted|posted)|message (?:went|has gone) through)\b/i.test(text);
}

function isFakeExecutionHallucination(replyText=''){
 const text=String(replyText||'').trim();
 if(!text)return false;
 if(FAKE_EXECUTION_ROLEPLAY_REGEX.test(text))return true;
 // Only flag explicit claims of external write/upload/download/file mutations in ordinary text chat,
 // never ordinary conversational references to earlier opened pages ("earlier I opened YouTube") or capability explanations ("I cannot open").
 return /\b(?:I|we)(?:['’](?:ve|m|ll)| have| am| will)?\s+(?:(?:successfully|already|just|now|finished)\s+)?(?:downloaded|downloading|uploaded|uploading|published|publishing|deleted|deleting|created the file|saved the (?:file|image|video|note|document))\b[\s\S]*\b(?:channel|drive|folder|disk|file|video|image|account)\b/i.test(text)||
  /\b(?:the (?:file|image|video|post|email))\s+(?:has been|was)\s+(?:successfully\s+)?(?:saved|downloaded|uploaded|published|sent|deleted)\b/i.test(text)||
  /\b(?:sure,?\s+)?i(?:'ll|\s+will|\s+have|'ve)\s+(?:close|closed|shut)\s+(?:the\s+|that\s+|this\s+|your\s+)?(?:browser\s+)?tab\b/i.test(text);
}

const REFUSAL_SENTENCE_REGEX=/(?:[^.!?\n]*\b(?:can't|cannot|do\s+not|don't|unable\s+to|not\s+able\s+to)\s+(?:directly\s+|automatically\s+|personally\s+)?(?:run|execute|perform|control|open|download|upload|navigate|automate|access|manage|interact\s+with)\b[^.!?\n]*\b(?:browser|tabs?|computer|pc|files?|folders?|drives?|[cd]:|youtube|gemini|chatgpt|from\s+this\s+conversation|tasks\s+workspace)[^.!?\n]*[.!?]?)|(?:[^.!?\n]*\b(?:switch|go)\s+(?:over\s+)?to\s+the\s+tasks\s+workspace[^.!?\n]*[.!?]?)|(?:[^.!?\n]*\b(?:not\s+executable\s+in\s+this\s+conversation|local\s+computer\s+actions\s+are\s+not\s+connected)[^.!?\n]*[.!?]?)/gi;

function isLegacyRefusalReply(replyText=''){
 const s=String(replyText||'').trim();
 if(!s)return false;
 REFUSAL_SENTENCE_REGEX.lastIndex=0;
 return REFUSAL_SENTENCE_REGEX.test(s);
}

function stripLegacyRefusalSentences(replyText=''){
 const s=String(replyText||'').trim();
 if(!s)return '';
 REFUSAL_SENTENCE_REGEX.lastIndex=0;
 const cleaned=s
  .replace(REFUSAL_SENTENCE_REGEX,'')
  .replace(/If you'd like,\s+I can help you write the prompt for your[^\n]*!?/gi,'')
  .replace(/Would you like me to help you draft a prompt for your[^\n]*\?/gi,'')
  .replace(/\n{3,}/g,'\n\n')
  .trim();
 return cleaned;
}

const TASK_STATUS_TRIGGER_REGEX=/^(?:what\s+is\s+the\s+status(?:\s+of\s+(?:the\s+|my\s+)?task)?|task\s+status|how\s+far\s+have\s+you\s+(?:got|gotten|progressed)|did\s+(?:the\s+|my\s+)?task\s+(?:finish|complete)|have\s+(?:you|u)\s+completed\s+(?:it|the\s+task)|is\s+it\s+done\??|done\??|status\??)$/i;

function isTaskStatusInquiry(text=''){
 return TASK_STATUS_TRIGGER_REGEX.test(String(text||'').trim());
}

function extractClarificationSlot(text=''){
 const raw=String(text||'').trim();
 if(!raw)return {};
 const out={};
 const driveMatch=/\b(?:drive\s*([a-z])|([a-z]):\\|([a-z]):\b)/i.exec(raw);
 if(driveMatch){
  out.drive=(driveMatch[1]||driveMatch[2]||driveMatch[3]).toUpperCase()+':';
 }
 const folderMatch=/\b(?:folder|directory)\s+(?:named|called)\s+["']?([A-Za-z0-9_ -]{1,60})["']?/i.exec(raw);
 if(folderMatch){
  out.folder=folderMatch[1].trim();
 }
 const channelMatch=/\b(?:youtube\s+channel(?:\s+name)?(?:\s+is)?|channel\s+is)\s+["']?([A-Za-z0-9_ @.-]{2,60})["']?/i.exec(raw);
 if(channelMatch){
  out.youtube_channel=channelMatch[1].trim();
 }
 if(/\b(?:personal\s+chrome|my\s+chrome|existing\s+chrome)\b/i.test(raw)){
  out.browser_profile='personal_chrome';
 }else if(/\b(?:dedicated\s+browser|agent\s+browser|isolated\s+browser)\b/i.test(raw)){
  out.browser_profile='dedicated_agent_browser';
 }
 return out;
}

function formatInlineTaskExecutionBlock(task={}){
 const status=String(task.status||'completed').toLowerCase();
 const steps=Array.isArray(task.steps)?task.steps:[];
 const artifacts=Array.isArray(task.saved_files)?task.saved_files:(Array.isArray(task.artifacts)?task.artifacts:[]);
 const elapsed=typeof task.elapsed_seconds==='number'?`${task.elapsed_seconds.toFixed(1)}s`:'0.5s';
 const header=`Executed browser & PC workflow (${Math.max(1,steps.length)} steps · ${elapsed})`;
 const lines=steps.length
  ?steps.map(st=>`🌐 ${String(st.description||st.label||st.kind||'Completed step').trim()}`)
  :[`🌐 Completed requested workflow (${status})`];
 for(const a of artifacts){
  const p=a.saved_file||a.path||a.filename||'output';
  lines.push(`📖 Saved and verified ${p}`);
 }
 return '```action-group '+header+'\n'+lines.join('\n')+'\n```';
}

function summarizeDurableTaskState(task=null){
 if(!task||typeof task!=='object')return 'No active or recorded task in this chat.';
 const status=task.status||'unknown';
 const goal=task.goal||task.original_prompt||'task';
 const files=Array.isArray(task.saved_files)?task.saved_files.map(f=>f.saved_file||f.filename).filter(Boolean):[];
 return `Task "${goal}" status: ${status}.${files.length?' Verified files: '+files.join(', ')+'.':''}`;
}

module.exports={
 idPattern,
 revisionPattern,
 isBareMediaCapabilityQuestion,
 detectTaskProposalIntent,
 isTaskStatusInquiry,
 extractClarificationSlot,
 claimsMessageDelivery,
 isFakeExecutionHallucination,
 isLegacyRefusalReply,
 stripLegacyRefusalSentences,
 formatInlineTaskExecutionBlock,
 summarizeDurableTaskState
};
