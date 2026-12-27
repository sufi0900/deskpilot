const {buildTurnMemoryGraph,formatTurnMemoryGraphBrief,extractEntitiesFromTurn}=require("./turn-memory-graph.cjs");
const {analyzeConversationalHierarchy,buildPreReplyDeliberationBrief}=require("./cognitive-deliberation.cjs");
// Sub-Phase 2A + Phase 3A + Phase 3C + Phase 10 (v0.84.0): Pragmatic Intent, Multi-Turn Dialogue State Machine, Discourse Backchannel, Recommendation, Ellipsis & Coreference Resolver for PC Voice Agent.

const {extractLinksFromHistory,extractSubstantiveHeadings,refineSearchQuery}=require('./task-controller.cjs');
const {buildSearchQuery}=require('./web-search.cjs');
const {isBareMediaCapabilityQuestion}=require('./durable-work.cjs');
const {collapseElongatedWords,isNextStepInquiry,isUnrequestedActionComplaint,matchEllipticalBrowserSearch,isBareMetaOrPronounQuery,isBareBrowserCapabilityQuestion,isCloseTabCommand,isConfirmingBrowserOpen,resolveConfirmingFileCreation,isCloseDuplicateTabsCommand,isDuplicateTabComplaint,isSoftDeclineOrNothingSpecific,isGreetingTurn,isReciprocalCheckIn,isConversationalPromptingCue,isClarificationOrConfusionFragment,isCuriousOrSkepticalReaction,isUnderstandingOrRealizationCue,isTruncatedOrFullCapabilityInquiry,isUserAskingForRecommendation,isOpenNewTabCommand}=require('./intent-kb.cjs');

const ORD_WORDS={
 first:1,'1st':1,one:1,'#1':1,'1':1,top:1,
 second:2,'2nd':2,two:2,'#2':2,'2':2,
 third:3,'3rd':3,three:3,'#3':3,'3':3,
 fourth:4,'4th':4,four:4,'#4':4,'4':4,
 fifth:5,'5th':5,five:5,'#5':5,'5':5,
 sixth:6,'6th':6,six:6,'#6':6,'6':6,
 seventh:7,'7th':7,seven:7,'#7':7,'7':7,
 eighth:8,'8th':8,eight:8,'#8':8,'8':8,
 ninth:9,'9th':9,nine:9,'#9':9,'9':9,
 tenth:10,'10th':10,ten:10,'#10':10,'10':10,
 last:99
};

// Pure discourse markers, thinking pauses, soft declines ("not really", "no"), and brief conversational acknowledgements
const DISCOURSE_BACKCHANNEL_REGEX=/^(?:🤔(?:️)?|so|oh+|ah+|uh+|umm+|er+|hmm+\d*|hmmm+\d*|hm+\d*|i\s+see|oh+\s+i\s+see|acha\s+g|accha\s+g|acha\s+ji|han\s+g|haan\s+ji|interesting|really|oh\s+really|wow+|wa+h+|hu+h+|wait|hold\s+on|let\s+me\s+think|ok(?:ay)?|ohk|k|kk|alright|got\s+it|understood|makes\s+sense|sounds\s+good|good|g00d|g--d|cool|nice|great|sure|fine|right|true|yep|yup+|yeah|yes|no+|nope+|nah+|not\s+really|nothing\s+(?:specific|in\s+particular|really|much|special|right\s+now)|not\s+(?:right\s+now|at\s+the\s+moment|yet)|maybe|perhaps|possibly|not\s+sure|i'?m\s+not\s+sure|idk|kind\s+of|kinda|sort\s+of|sorta|i\s+guess|shayad)[.!?\s]*$/i;

function isDiscourseBackchannel(text=''){
 const raw=String(text||'').replace(/[🤔💭✨👍👌]+/gu,'').trim();
 if(!raw&&/🤔/.test(String(text||'')))return true;
 const collapsed=collapseElongatedWords(raw);
 return DISCOURSE_BACKCHANNEL_REGEX.test(raw)||DISCOURSE_BACKCHANNEL_REGEX.test(collapsed)||isSoftDeclineOrNothingSpecific(raw)||isConversationalPromptingCue(raw)||isClarificationOrConfusionFragment(raw)||isCuriousOrSkepticalReaction(raw)||isUnderstandingOrRealizationCue(raw);
}

function cleanTopicLabel(raw=''){
 const trimmed=String(raw||'').trim();
 if(!trimmed||isDiscourseBackchannel(trimmed)||isNextStepInquiry(trimmed)||isUserAskingForRecommendation(trimmed)||isUnrequestedActionComplaint(trimmed)||isDuplicateTabComplaint(trimmed)||isCloseDuplicateTabsCommand(trimmed)||isBareBrowserCapabilityQuestion(trimmed)||isCloseTabCommand(trimmed)||matchEllipticalBrowserSearch(trimmed))return '';
 if(/^(?:hi+|hello+|helo+|hailo+|hey+|salam|aoa|what\s+are\s+(?:you|u)\s+doing|how\s+are\s+(?:you|u))[?!.\s]*$/i.test(collapseElongatedWords(trimmed)))return '';
 const s=trimmed
  .replace(/https?:\/\/[^\s)]+/gi,'')
  .replace(/\b(?:what\s+are\s+the|what\s+is\s+the|can\s+you|could\s+you|help\s+me|open|search\s+for|research\s+for|fresh\s+research\s+for|on\s+going|ongoing|tje|teh)\b/gi,' ')
  .replace(/[^\p{L}\p{N}\s_-]+/gu,' ')
  .replace(/\s+/g,' ')
  .trim();
 if(!s||isBareMetaOrPronounQuery(s))return '';
 return s.length>=3?s.slice(0,55):'';
}

// Phase 3C: Multi-Turn Dialogue State Machine & Conversational Register Tracker
function trackDialogueState(text='',history=[],capturedBrowser=null){
 const raw=String(text||'').trim();
 const ws=buildWorkspaceState(history,capturedBrowser);
 const isBilingual=/\b(?:acha|accha|bhai|yaar|kya|kaise|kahan|nahi|sahi|galat|batao|karo|dekho|mujhe|mera|meri|hai|hain|aur|toh|na)\b/i.test(raw)||/[\u0900-\u097F\u0600-\u06FF]/.test(raw);
 const isCorrectionOrFrustration=/\b(?:no\s+i\s+meant|i\s+said|not\s+that|wrong|incorrect|you\s+didn't|u\s+didnt|why\s+did(?:n't)?\s+you|still\s+not|galat|sahi\s+nahi|mistake|failed\s+again|broken|useless)\b/i.test(raw);
 const hasOpenQuestionInLastAssistant=/\?\s*$/.test(String(ws.lastAssistant||'').trim());
 const isShortFilterOrSelection=raw.split(/\s+/).length<=6&&!isDiscourseBackchannel(raw)&&hasOpenQuestionInLastAssistant&&/\b(?:free|paid|open\s+source|first|second|third|both|all\s+of\s+them|none|cheapest|best\s+one|for\s+beginners|for\s+windows|for\s+python)\b/i.test(raw);

 let register='standard_collaborative';
 if(isCorrectionOrFrustration)register='corrective_or_frustrated';
 else if(isDiscourseBackchannel(raw))register='discourse_backchannel';
 else if(isBilingual)register='bilingual_natural';
 else if(raw.split(/\s+/).length>=25)register='detailed_analytical';

 const stateNotes=[];
 if(register==='corrective_or_frustrated'){
  stateNotes.push('User register (corrective): The user is correcting an earlier turn or pointing out a gap. Acknowledge the correction directly in one brief, grounded sentence without robotic apologies or defensive excuses (and never claim a real browser action was "simulated"), then immediately provide the corrected answer or next step.');
 }
 if(register==='bilingual_natural'){
  stateNotes.push('User register (multilingual/Roman Urdu/Hindi): Understand the full pragmatic intent of the mixed-language input naturally and reply in clear, calm, natural English.');
 }
 if(isShortFilterOrSelection&&ws.activeTopic){
  stateNotes.push(`Dialogue continuation: The user is answering or narrowing your previous question on "${ws.activeTopic}" with the filter/choice "${raw}". Apply "${raw}" directly to "${ws.activeTopic}".`);
 }

 return {
  register,
  isBilingual,
  isCorrectionOrFrustration,
  hasOpenQuestionInLastAssistant,
  isShortFilterOrSelection,
  activeTopic:ws.activeTopic,
  dialogueStateNote:stateNotes.length?'\n'+stateNotes.join('\n'):''
 };
}

function buildWorkspaceState(history=[],capturedBrowser=null){
 const userTurns=Array.isArray(history)?history.filter(m=>m?.role==='user'&&typeof m.text==='string'):[];
 const assistantTurns=Array.isArray(history)?history.filter(m=>m?.role==='assistant'&&typeof m.text==='string'):[];
 const lastMeaningfulUser=[...userTurns].reverse().find(m=>!isDiscourseBackchannel(m.text)&&!matchEllipticalBrowserSearch(m.text)&&!isNextStepInquiry(m.text)&&!isUserAskingForRecommendation(m.text))?.text||userTurns.at(-1)?.text||'';
 const lastUser=userTurns.at(-1)?.text||'';
 const lastAssistantMsg=assistantTurns.at(-1)||null;
 const lastAssistant=lastAssistantMsg?.text||'';
 const recentAssistantReplies=assistantTurns.slice(-3).map(m=>String(m.text||'').trim());
 const activePage=capturedBrowser?.pages?.[0]||null;
 const pageHeadings=activePage?extractSubstantiveHeadings(activePage):[];
 const pageLinks=Array.isArray(activePage?.links)?activePage.links:[];
 const historyLinks=extractLinksFromHistory(history);

 const numberedItems=[];
 if(historyLinks.length>=2){
  for(const l of historyLinks){
   numberedItems.push({index:l.index||numberedItems.length+1,title:l.title,url:l.url,snippet:l.snippet||''});
  }
 }else if(pageHeadings.length>=2){
  pageHeadings.forEach((h,idx)=>{
   numberedItems.push({index:idx+1,title:h.title,url:h.url||'',snippet:h.snippet||''});
  });
 }else if(pageLinks.length>=2){
  pageLinks.slice(0,15).forEach((l,idx)=>{
   numberedItems.push({index:l.index||idx+1,title:l.title,url:l.url,snippet:l.snippet||''});
  });
 }

 let lastActionKind='chat';
 if(lastAssistantMsg?.execution_receipt?.task_id){
  lastActionKind=/(?:google\.com\/search|duckduckgo\.com|bing\.com\/search)/i.test(String(activePage?.url||''))?'browser_serp':'browser_page';
 }else if(lastAssistantMsg?.search?.used||(Array.isArray(lastAssistantMsg?.sources)&&lastAssistantMsg.sources.length)){
  lastActionKind='web_search';
 }

 const recentValidSearchMsg=[...assistantTurns].reverse().find(m=>m?.search?.query&&!isBareMetaOrPronounQuery(m.search.query)&&!/^(?:try\s+to\s+search|search\s+on\s+the\s+opend)/i.test(m.search.query));
 const lastSearchQuery=recentValidSearchMsg?.search?.query||'';
 const activeTopic=lastSearchQuery||(activePage?.title?`${activePage.title}`:'')||cleanTopicLabel(lastMeaningfulUser);

 return {
  lastUser,
  lastSearchQuery,
  lastMeaningfulUser,
  lastAssistant,
  recentAssistantReplies,
  lastActionKind,
  activeTopic,
  activePage,
  numberedItems
 };
}

function resolveConversationalIntent(text='',history=[],capturedBrowser=null){
 const hierarchyFrame=analyzeConversationalHierarchy(text,history,capturedBrowser);
 const deliberationBrief=buildPreReplyDeliberationBrief(hierarchyFrame);
 const {understandTurnDeterministically}=require('./turn-understander.cjs');
 const turnMemoryGraph=buildTurnMemoryGraph([...(Array.isArray(history)?history:[]),{role:'user',text}],capturedBrowser);
 const memoryGraphBrief=formatTurnMemoryGraphBrief(turnMemoryGraph);
 const semanticTurnFrame=understandTurnDeterministically(text,history,capturedBrowser);
 const rawRes=_resolveConversationalIntentCore(text,history,capturedBrowser);
 const shouldIncludeGraphBrief=rawRes.kind!=='discourse_backchannel'&&rawRes.kind!=='greeting_turn'&&rawRes.kind!=='reciprocal_check_in'&&rawRes.kind!=='recommendation_inquiry';
 return {...rawRes,hierarchyFrame,deliberationBrief,turnMemoryGraph,memoryGraphBrief,semanticTurnFrame,resolvedContextNote:(rawRes.resolvedContextNote||'')+(shouldIncludeGraphBrief?memoryGraphBrief:'')};
}
function _resolveConversationalIntentCore(text='',history=[],capturedBrowser=null){
 const raw=String(text||'').trim();
 const clean=raw.replace(/\b(?:teh|tje)\b/gi,'the').replace(/\badn\b/gi,'and').replace(/\bserach\b/gi,'search').replace(/\bmanaul\b/gi,'manual').replace(/\b(?:expection|expections)\b/gi,'expectations').replace(/\s+/g,' ');
 const state=buildWorkspaceState(history,capturedBrowser);
 const dialogueState=trackDialogueState(clean,history,capturedBrowser);

 // 0a-0. Confirming Document / PDF / Word / Excel Creation ("now search in details about latest ai news and craete a pdf doc" -> "Would you like me to help you create a PDF document...?" -> "yes create it")
 const confirmedDoc=resolveConfirmingFileCreation(clean,history);
 if(confirmedDoc&&confirmedDoc.rewrittenGoal){
  return {
   kind:'confirm_file_creation',
   rewrittenGoal:confirmedDoc.rewrittenGoal,
   resolvedItem:null,
   dialogueState,
   resolvedContextNote:'',
   isQuestionImperative:false
  };
 }

 // 0a. Confirming a Browser Open Offer or Elliptical New Tab Reply ("can u open a browser for me" -> "yes", or "What would you like to open in a new tab?" -> "new empty tab")
 if(isOpenNewTabCommand(clean)||isConfirmingBrowserOpen(clean,history)){
  return {
   kind:'confirm_browser_open',
   rewrittenGoal:'now open a new tab',
   resolvedItem:null,
   dialogueState,
   resolvedContextNote:'',
   isQuestionImperative:false
  };
 }

 // 0a-1. Elliptical Browser Channel Switch ("now search on browser tab", "now search the same query on manaul google browser", "try to search on the browser", "search on the opend browser tab", "can't you have ability to open the browser and search the query by urself")
 const channelSwitchMatch=/^(?:(?:ok|okay|no|instead|now|please|can(?:'t|not)?\s+(?:you|u)(?:\s+have\s+(?:the\s+)?ability\s+to)?|try\s+to)\s+)*(?:(?:open\s+(?:the\s+|a\s+)?browser\s+and\s+)?(?:do|run|search|look\s+up|open|check)\s+(?:for\s+)?(?:it|that|this|them|the\s+(?:same\s+)?query)?\s*(?:(?:in|on|using)\s+(?:the\s+|a\s+)?(?:manual\s+|manaul\s+|open(?:ed)?\s+|opend\s+)?(?:google\s+)?browser(?:\s+tab)?|by\s+(?:yourself|urself))|(?:in|on|using)\s+(?:the\s+)?(?:open(?:ed)?\s+|opend\s+)?browser(?:\s+tab)?)(?:\s+instead|\s+please|\s+now|\s+by\s+(?:yourself|urself))*[?!.\s]*$/i.exec(clean)||matchEllipticalBrowserSearch(clean);
 if(channelSwitchMatch&&(state.activeTopic||state.lastMeaningfulUser||state.lastSearchQuery)){
  const rawCandidate=state.lastSearchQuery||buildSearchQuery(state.lastMeaningfulUser,[])||state.activeTopic||state.lastMeaningfulUser;
  const priorTopic=refineSearchQuery(rawCandidate).replace(/\bgemini\b/gi,'Gemini');
  if(priorTopic&&!isBareMetaOrPronounQuery(priorTopic)){
   return {
    kind:'elliptical_browser_switch',
    rewrittenGoal:`open browser and search for ${priorTopic}`,
    dialogueState,
    resolvedContextNote:'',
    isQuestionImperative:false
   };
  }
 }

 // 0a-1b. Bare Media Capability Question ("can u create image", "can you generate a video")
 if(isBareMediaCapabilityQuestion(clean)){
  return {
   kind:'media_capability_inquiry',
   rewrittenGoal:null,
   resolvedItem:null,
   dialogueState,
   resolvedContextNote:'\nCapability boundary note: The user is asking whether you can create/generate images or videos. Explain naturally in your own words that you cannot directly generate or render AI images/videos inside local chat, and offer practical ways you CAN help right now (such as opening ChatGPT, Gemini, or Bing Image Creator in a browser tab, searching the web for images and downloading them to their PC, or crafting detailed image prompts).',
   isQuestionImperative:false
  };
 }

 // 0a-2. Elliptical Clarification of an Office / PC Document ("now can u open the mic doc ?" -> "i mean Microsoft document" / "i mean the word document")
 const officeClarifyMatch=/^(?:(?:i\s+mean|i\s+meant|no[, ]*|it'?s|the|a|an)\s+)*(?:microsoft\s+(?:word\s+)?doc(?:ument)?|mic\s*doc(?:ument)?|ms\s*(?:word\s*)?doc(?:ument)?|word\s+doc(?:ument)?|docx(?:\s+file|\s+document)?|excel\s+(?:file|spreadsheet|workbook)|powerpoint(?:\s+presentation|\s+file)?)[?!.\s]*$/i.exec(clean);
 if(officeClarifyMatch){
  const prevUserLow=String(state.lastUser||'').toLowerCase();
  const prevWasOpenOrRead=/\b(?:open|read|show|view|check|launch|preview)\b/.test(prevUserLow)||/couldn't open or read the page|CONTROLLER_ACTION_FAILED/i.test(state.lastAssistant);
  if(prevWasOpenOrRead){
   const rawKind=officeClarifyMatch[0].toLowerCase();
   const targetExt=/excel|spreadsheet|workbook/.test(rawKind)?'xlsx':/powerpoint|presentation/.test(rawKind)?'pptx':'docx';
   return {
    kind:'elliptical_office_open',
    rewrittenGoal:`open the latest .${targetExt} document`,
    resolvedItem:null,
    dialogueState,
    resolvedContextNote:'',
    isQuestionImperative:false
   };
  }
 }

 // 0a-2b. Opening Greeting ("heeey hi", "hello", "hey") or Unpunctuated Reciprocal Check-In ("good and u", "fine and u", "how are u")
 if(isGreetingTurn(clean)){
  return {
   kind:'greeting_turn',
   rewrittenGoal:null,
   resolvedItem:null,
   dialogueState,
   resolvedContextNote:'\nOpening greeting rule: Greet the user calmly and naturally in 1–2 concise sentences and ask how you can help today. Do NOT ask open-ended small talk like "How\'s your day going?".',
   isQuestionImperative:false
  };
 }
 if(isReciprocalCheckIn(clean)){
  return {
   kind:'reciprocal_check_in',
   rewrittenGoal:null,
   resolvedItem:null,
   dialogueState,
   resolvedContextNote:'\nReciprocal check-in rule: The user is saying they are doing well and asking "and how are you?". Acknowledge briefly that you are glad they are doing well, state that you are doing well and ready to help, and ask what they would like to work on today. NEVER say "You too!".',
   isQuestionImperative:false
  };
 }

 // 0a-3. User Turning Question Back for Recommendation ("what u say", "what do you suggest", "you tell me")
 if(isUserAskingForRecommendation(clean)){
  const activeContextHint=state.activeTopic?` (connecting naturally to our current topic "${state.activeTopic}")`:'';
  return {
   kind:'recommendation_inquiry',
   rewrittenGoal:null,
   resolvedItem:null,
   dialogueState,
   resolvedContextNote:`\nRecommendation request ("what do you say / suggest?"): The user is asking for your suggestion${activeContextHint}. Reply in a calm, neutral, professional tone—suggest 2–3 practical options we can work on right now (such as researching a live topic on the web, opening websites in the browser, or creating a Word .docx or PDF document). Never cite unrelated past files or old tasks from other chats, and never interpret "what u say" as asking you to repeat your last message.`,
   isQuestionImperative:true
  };
 }

 // 0. Discourse Backchannels, Curious Reactions ("really?"), Soft Declines ("not really", "no") & Thinking Pauses ("oh", "hmmm", "ok", "yes")
 if(isDiscourseBackchannel(clean)){
  const priorOffer=/\b(?:would\s+you\s+like|do\s+you\s+want\s+me\s+to|let\s+me\s+know\s+if\s+you'd\s+like\s+me\s+to\s+explain|shall\s+i\s+explain)\b/i.test(state.lastAssistant);
  const isYesToOffer=/^(?:yes|yep|yeah|sure|please|ok\s+please)$/i.test(clean)&&priorOffer;
  if(!isYesToOffer){
   const isCurious=isCuriousOrSkepticalReaction(clean);
   const isClarifyFrag=isClarificationOrConfusionFragment(clean);
   return {
    kind:'discourse_backchannel',
    rewrittenGoal:null,
    resolvedItem:null,
    dialogueState,
    resolvedContextNote:isClarifyFrag
     ?'\nShort clarification cue ("What?"): Reply in 1–2 calm, direct, natural sentences clarifying your previous message and asking what topic or task the user would like to work on. NEVER start with "You\'re asking \'what\'" or analyze the user\'s phrasing.'
     :isCurious
      ?'\nBrief reaction ("Really?"): Reply in 1–2 calm, natural, professional sentences confirming what you can help with and asking what topic, website, or task they would like to try. Avoid hype, emojis, or phrases like "Challenge accepted!".'
      :'\nBrief conversational pause/acknowledgement: Reply in 1–2 calm, natural sentences connecting to the current conversation without hype, emojis, or meta-analysis of the user\'s words. Never reply with a bare one-word "Got it." or "Okay.", and never repeat "Take your time".',
    isQuestionImperative:false
   };
  }
 }

 // 0b. Unrequested / Partial Action Complaint ("why did you open forbes?", "why u opened it ? i didn't ask for any specific website")
 if(isUnrequestedActionComplaint(clean)){
  const openedSiteMatch=/\bwhy\s+(?:did\s+)?(?:you|u)\s+(?:just\s+)?(?:open(?:ed)?|launch(?:ed)?|visit(?:ed)?)\s+([a-z0-9._-]{2,35})\b/i.exec(clean);
  const namedSite=openedSiteMatch&&!/^(?:it|that|this|the|a|tab|browser|for)$/i.test(openedSiteMatch[1])?openedSiteMatch[1]:'';
  const openedHosts=Array.isArray(capturedBrowser?.last_task?.opened_hosts)?capturedBrowser.last_task.opened_hosts:[];
  const note=namedSite
   ?`\nUser question about opened website ("${namedSite}"): Be 100% honest and grounded in the actual execution history (opened hosts: ${JSON.stringify(openedHosts)}). NEVER claim that opening ${namedSite} was a "simulated browser action" or "scenario setup". Acknowledge honestly that ${namedSite} was opened from the previous research mention instead of opening all of the research sources and saving the PDF/document, apologize briefly without excuses, and offer to either close that tab or open all the research links and save the PDF/Word report right now.`
   :'\nUser feedback: The user is pointing out that they did not ask to open a specific website. Acknowledge this briefly and directly in one natural sentence (e.g., apologizing for opening the tab and asking if they want to close it or open a specific website). Do NOT lecture about comfort levels or claim the action was simulated.';
  return {
   kind:'unrequested_action_complaint',
   rewrittenGoal:null,
   resolvedItem:null,
   dialogueState,
   resolvedContextNote:note,
   isQuestionImperative:false
  };
 }

 // 0c. Next-Step Transition Inquiry ("so whats next", "what's next", "what now", "now what", "ab kya karein")
 if(isNextStepInquiry(clean)){
  const hasOpenTab=Boolean(state.activePage?.title||state.activePage?.url||capturedBrowser?.tab_memory?.length);
  const contextSubject=state.activeTopic||state.activePage?.title||'';
  const note=hasOpenTab
   ?`\nConversational transition ("what's next"): The user is asking what to do next. NEVER say "Glad to hear that!", never echo the user's previous backchannel ("Okayyyy!"), and never repeat your previous reply. Suggest 2–3 brief, concrete next steps grounded in ${JSON.stringify(String(contextSubject||'the open browser tab').slice(0,100))} (such as exploring the page further, comparing open tabs, or saving the findings into a PDF or Word document).`
   :`\nConversational transition ("what's next"): The user is asking what to do next, and no browser tab or topic is open yet. NEVER say "Glad to hear that!", never echo a previous backchannel ("Okayyyy!"), and do NOT claim a tab is currently open. Briefly suggest 2–3 helpful ways to begin (such as researching a topic on the web, opening websites in the browser, or creating a document).`;
  return {
   kind:'next_step_inquiry',
   rewrittenGoal:null,
   resolvedItem:null,
   dialogueState,
   resolvedContextNote:note,
   isQuestionImperative:true
  };
 }

 // 2. Conversational Deep-Dive on an Ordinal Item ("tell me more about the 2nd one", "explain #3", "what does the 4th tool do?", "compare #1 and #2")
 const isBrowserNavVerb=/\b(?:open|click|tap|visit|navigate\s+to|go\s+to|copy|paste)\b/i.test(clean);
 if(!isBrowserNavVerb&&state.numberedItems.length>=2){
  const ordRegex=/\b(?:tell\s+(?:me|em)\s+(?:more\s+)?about|explain|describe|what\s+(?:is|about|does)|how\s+does|details?\s+(?:on|about|for)|pros\s+and\s+cons\s+of)\s+(?:the\s+)?(?:number\s+|no\.?\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|seventh|7th|eighth|8th|ninth|9th|tenth|10th|last|#[1-9]|#10|[1-9]|10)(?:\s+(?:one|tool|item|website|result|option|app|model|section|article))?\b/i;
  const m=ordRegex.exec(clean);
  if(m){
   const key=m[1].toLowerCase();
   const targetIdx=ORD_WORDS[key]||Number.parseInt(key.replace(/\D+/g,''),10)||1;
   const chosen=targetIdx===99?state.numberedItems.at(-1):(state.numberedItems.find(x=>x.index===targetIdx)||state.numberedItems[targetIdx-1]);
   if(chosen){
    return {
     kind:'ordinal_item_followup',
     rewrittenGoal:null,
     resolvedItem:chosen,
     dialogueState,
     resolvedContextNote:`\nResolved conversational reference (quoted data): The user is asking about item #${chosen.index} from the current list: "${chosen.title}"${chosen.url?` (${chosen.url})`:''}${chosen.snippet?` — ${chosen.snippet}`:''}. Focus your answer specifically on this item.`+dialogueState.dialogueStateNote,
     isQuestionImperative:true
    };
   }
  }
 }

 // 2b. Phase R4: Dual-Entity / Multi-Entity Comparative Follow-Up ("what about both", "compare both", "tell me about both of them", "how do they compare")
 if(!isBrowserNavVerb&&/^(?:what\s+about\s+both(?:\s+of\s+them)?|how\s+about\s+both(?:\s+of\s+them)?|compare\s+both(?:\s+of\s+them)?|tell\s+(?:me|em)\s+(?:more\s+)?about\s+both(?:\s+of\s+them)?|both\s+of\s+them|how\s+do\s+(?:they|both)\s+compare|compare\s+(?:them|the\s+two))[?!.\s]*$/i.test(clean)){
  const recentEntities=extractEntitiesFromTurn(state.lastAssistant,[]);
  const pair=recentEntities.length>=2?recentEntities.slice(0,3):state.numberedItems.slice(0,2).map(it=>({name:it.title,source_url:it.url}));
  if(pair.length>=2){
   const recentNoLinks=Array.isArray(history)&&history.filter(m=>m?.role==='user').slice(-3).some(m=>/\b(?:don'?t|do\s+not|no|without|stop\s+giving|skip(?:\s+the)?)\s+(?:give\s+(?:me\s+)?|show\s+(?:me\s+)?|include\s+|send\s+(?:me\s+)?)?(?:any\s+|the\s+)?(?:links?|urls?)\b/i.test(String(m.text||'')));
   const pairNames=pair.map(e=>e.name||e.title).join(' and ');
   return {
    kind:'comparative_both_followup',
    rewrittenGoal:null,
    resolvedItem:null,
    resolvedEntities:pair,
    dialogueState,
    resolvedContextNote:`\nResolved dual-entity comparison ("both"): The user is asking to compare ${pairNames} from your previous message. Compare ${pairNames} directly across capabilities, model sizes/licensing, and practical suitability for their use case.${recentNoLinks?' Honor the active no-links constraint (plain text only, no URLs).':''}`+dialogueState.dialogueStateNote,
    isQuestionImperative:true
   };
  }
 }

 // 3. Elliptical Topic Continuation & Focused Follow-Up Question ("if i did will my 7 day free trial also end?", "what about its pricing?", "and for Windows?")
 const isFocusedConsequenceFollowup=/^(?:if\s+i\s+(?:did|do(?:\s+that|\s+this|\s+so)?|remove\s+it|cancel\s+it|delete\s+it)|what\s+happens\s+if\s+i|will\s+(?:my|the|it)\s+[\s\S]*\b(?:also|still|end|stop|cancel|expire)|does\s+(?:that|it)\s+(?:also\s+)?(?:end|cancel|stop|affect))\b/i.test(clean);
 const isShortElliptical=(clean.split(/\s+/).length<=12&&/\b(its|their|it|those|them|pricing|cost|free|open\s+source|pros\s+and\s+cons|alternatives|competitors|free\s+trial)\b/i.test(clean))||dialogueState.isShortFilterOrSelection||isFocusedConsequenceFollowup;
 const isQuestionImperative=/^(?:(?:ok|okay|hey|please|now|so)\s+)*(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+)?(?:search|research|find|look\s+up|explain|teach|tell|summarize|compare|list|show|give|help|write|describe)\b/i.test(clean);

 let resolvedContextNote=dialogueState.dialogueStateNote;
 if(isShortElliptical&&state.activeTopic){
  resolvedContextNote+=`\nActive conversation subject (for pronoun/ellipsis resolution): ${String(state.activeTopic).slice(0,140)}.`;
 }
 if(isFocusedConsequenceFollowup){
  resolvedContextNote+=`\nFollow-up question rule: Answer ONLY the user's new follow-up question directly in the first sentence. Do NOT repeat the step-by-step instructions from your previous message, and do NOT write "Regarding your second question:".`;
 }
 if(isQuestionImperative){
  resolvedContextNote+=`\nPragmatic intent note: The user phrased a command as a polite question ("can you..."). Provide the complete answer or findings immediately—never reply with a pre-action promise like "Yes, I can do that" or "Let me look that up for you".`;
 }

 return {
  kind:isQuestionImperative?'question_imperative':isShortElliptical?'elliptical_followup':'standard',
  rewrittenGoal:null,
  resolvedItem:null,
  dialogueState,
  resolvedContextNote,
  isQuestionImperative
 };
}

module.exports={buildWorkspaceState,trackDialogueState,resolveConversationalIntent,isDiscourseBackchannel};
