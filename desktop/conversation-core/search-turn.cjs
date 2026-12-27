const {isDiscourseBackchannel}=require('./intent-resolver.cjs');
const {isCloseTabCommand,isUnrequestedActionComplaint,isNextStepInquiry,isBareBrowserCapabilityQuestion}=require('./intent-kb.cjs');
// The interpreter selects an operation on a recorded entity. It cannot supply a new
// query, invent a tab, or turn a status question into a browser write.
const siteName=host=>({'google.com':'Google','bing.com':'Bing','duckduckgo.com':'DuckDuckGo'})[String(host||'').replace(/^(?:www\.|html\.)/,'')]||'the browser';
const choices={
 submit_draft:'Run the exact verified query that is already in the browser field, then read the result.',
 inspect_search:'Read the existing search page without submitting anything.',
 search_status:'Explain what actually happened to the search using its recorded state. No action.',
 clarify:'The intended search or operation is ambiguous.',
 chat:'The user is conversing, changing subject, asking for advice, or supplying a new literal query.'
};
const normalize=text=>String(text||'').normalize('NFKC').toLowerCase().replace(/[’']/g,'')
 .replace(/\b(?:plz|pls)\b/g,'please').replace(/\bu\b/g,'you')
 .replace(/\b(?:saerch|serach|seach|serch)(ed|ing)?\b/g,(_,suffix)=>'search'+(suffix||''))
 .replace(/[^\p{L}\p{N}#]+/gu,' ').trim();
const cleanLead=s=>s.replace(/^(?:(?:okay|ok|now|then|please|just|kindly|actually|so|can you|could you|would you|will you) )+/,'');
const reportSuffix=/\s+(?:and|then)\s+(?:(?:then|please)\s+)*(?:tell|show|give|read|report|summarize|describe|see)\b/;
const searchVerb=/^(?:search(?: for)?|look up|look|google|submit|run|execute|send through|hit enter|press enter)\b/;
const fieldRef=/\b(?:typed|pasted|entered|filled|in the (?:field|box|bar)|search (?:bar|box|field)|that headline|current query|current search)\b/;
const statusShape=/^(?:have you|did you|has it been|was it|is it|you have|you already|you) (?:actually |already |really |ever )?(?:search(?:ed)?|submit(?:ted)?|look(?:ed)? (?:it|that) up|run (?:it|that))(?:(?: (?:for|it|that|this|one|yet|already|on|in|the|browser|google|bing|duckduckgo|search|box|bar|field|input|headline|query|or|not))*)$/;
const nonInstruction=/\b(?:dont|do not|didnt|did not|never|avoid|without|instead of|before you|rather than|stop|cancel|unless|suppose|hypothetical|if you|whether to|told you|tell you|ask you|asked you|shouldnt|should not|close|shut)\b|^(?:how (?:do|does|can|would|should|did)|what (?:does|is|are|if)|explain|teach|define|translate|quote|write|draft|pretend|imagine|why|should (?:i|we)|can i)\b/;
const fieldWords=new Set('it this that the my your current existing already typed entered pasted copied selected filled highlighted text input headline title query search story term terms phrase keywords words wording value field box bar searchbox searchbar contents whats whatever what you i we have had just put in into inside on from with is was sitting there earlier last same one for up google bing duckduckgo please now again'.split(' '));

function searchStatus(state){
 if(!state)return 'I don’t have a verified browser search to report in this chat.';
 const name=siteName(state.host),q='“'+state.query.slice(0,200)+'”';
 switch(state.stage){
  case 'prepared':return 'I entered '+q+' in '+name+'. I haven’t submitted that search.';
  case 'challenge':return (state.attempted?'I submitted '+q+' to '+name+'. ':'I checked the '+name+' tab. ')+name+' asked for human verification before showing results.';
  case 'results':return (state.attempted?'Yes. I searched for '+q+' on '+name+' and saw the results.':'I saw results for '+q+' in '+name+'. I can’t verify who submitted it.');
  case 'result_page':return (state.attempted?'I submitted '+q+' to '+name+'. ':'I checked '+name+'. ')+'I saw the matching search page, but couldn’t verify individual results.';
  case 'changed':return 'The original search field or page changed. I couldn’t verify a completed search for '+q+'.';
  default:return 'I couldn’t confirm that '+name+' completed the search for '+q+'.';
 }
}
function readPlan(state){
 return {plan:{kind:'sequence',steps:[{action:'inspect_task_page',source_task_id:state.task_id,check_search:true}]}};
}
function submitPlan(state){
 if(state.stage!=='prepared')return readPlan(state);
 return {plan:{kind:'sequence',steps:[{action:'key',key:'Enter',source_task_id:state.task_id}]}};
}
function clarifySearch(state){
 if(!state)return {reply:'Which search or search box do you mean?'};
 const q='“'+state.query.slice(0,160)+'”',site=siteName(state.host);
 return state.stage==='prepared'?{reply:q+' was entered in '+site+'. Do you want me to submit that query?',confirmSearch:state.task_id}:
  {reply:'Do you mean the '+site+' results for '+q+', or a different search?'};
}
function searchFeatures(text){
 const phrase=cleanLead(normalize(text));
 const main=phrase.split(reportSuffix,1)[0].replace(/ (?:on|in|using) (?:the )?(?:google|bing|duckduckgo)(?: search (?:field|box|bar))?$/,'');
 const verb=main.match(searchVerb)?.[0];
 const object=verb?main.slice(verb.length).trim():'';
 const relative=!object||object.split(' ').every(t=>fieldWords.has(t));
 return {phrase,main,verb,object,relative,status:statusShape.test(phrase),field:fieldRef.test(phrase)};
}
function wantsSearchMemory(text){
 const f=searchFeatures(text);
 return f.status||f.field||Boolean(f.verb&&f.relative);
}
function isFollowingSearch(state,focus,history){
 if(focus?.task_id!==state.task_id&&(!focus||focus.steps?.length||focus.status==='running'))return false;
 const lastReceipt=history.findLastIndex(m=>m.role==='assistant'&&m.execution_receipt?.task_id===state.task_id);
 const since=history.slice(lastReceipt+1).filter(m=>m.role==='user');
 // Ordinary conversation may introduce a nearer referent for "it". Keep the
 // saved field available by explicit reference without silently reclaiming focus.
 return since.every(m=>{
  const features=searchFeatures(m.text);
  return isDiscourseBackchannel(m.text)||features.status||features.field||Boolean(features.verb&&features.relative);
 });
}
function availableChoices(state,allowSubmit){
 return Object.fromEntries(Object.entries(choices).filter(([key])=>key!=='submit_draft'||allowSubmit&&state.stage==='prepared'));
}

async function resolveSearchTurn({text,state,focus,history=[],choose}){
 if(isCloseTabCommand(text)||isUnrequestedActionComplaint(text)||isNextStepInquiry(text)||isBareBrowserCapabilityQuestion(text))return null;
 const last=history.at(-1);
 const f=searchFeatures(text);
 if(last?.role==='assistant'&&last.confirm_search && /^(?:yes(?: please)?|yep|go ahead|please do|do it|sure|ok(?:ay)?)$/.test(f.phrase)){
  return state?.task_id===last.confirm_search && state.stage==='prepared'?submitPlan(state):{reply:'That search is no longer the pending draft. Which query should I use?'};
 }
 if(f.status){
  const web=history.findLastIndex(m=>m.role==='assistant'&&m.search?.used&&m.sources?.length);
  const browser=history.findLastIndex(m=>m.execution_receipt?.task_id && m.execution_receipt.task_id===state?.task_id);
  if(web>browser && !/\b(?:google|bing|duckduckgo|browser|field|bar)\b/.test(f.phrase)){
   const turn=history[web];
   return {reply:'Yes. I found web sources for “'+turn.search.query+'”.'};
  }
  return {reply:searchStatus(state)};
 }
 const referencesField=f.field||/^(?:it|this|that)(?: up)?$/.test(f.object);
 // Literal quoted text is data. Never substitute the earlier headline for it.
 if(/["“”]|https?:\/\//i.test(text))return null;
 if(nonInstruction.test(f.phrase))return state&&/\b(?:search|submit|enter|run it)\b/.test(f.phrase)?{chat:true}:null;
 const hold=/^(?:can you )?(?:hold|wait|leave|keep)\b/.test(f.phrase);
 if(hold&&state&&referencesField)return {reply:searchStatus(state)};
 const explicitTarget=f.phrase.match(/\b(?:google|bing|duckduckgo)\b/g)||[];
 if(state&&explicitTarget.some(site=>site!==siteName(state.host).toLowerCase()))return null;
 // A recognised search command with its own topic belongs to the ordinary search path.
 const novelReference=/\b(?:it|that|this|those|the one|already|you (?:typed|entered|pasted))\b/.test(f.object);
 if(f.verb&&!f.relative&&!novelReference)return null;
 if(/\b(?:new|another|fresh|different) tab\b|\b(?:instead|except|copy|delete|email|upload|download|rewrite|compare|translate|chatgpt)\b/.test(f.phrase))return null;
 if(!state)return f.verb&&referencesField?clarifySearch(null):null;
 const follows=isFollowingSearch(state,focus,history);
 const explicitlyBound=f.field||f.phrase.includes(normalize(state.query));
 if(f.verb && f.relative){
  if(!follows&&!explicitlyBound)return clarifySearch(state);
  return submitPlan(state);
 }
 // For a novel reference, let the model interpret the user's wording. Keep the
 // object and target outside its output schema. A detached pronoun cannot submit.
 if(!follows&&!explicitlyBound)return null;
 const contextual=/\b(?:it|that|those|this|through|there|comes back|comes up|turns up|comes out|hits|results?|matches|query|search|keywords|headlines?|field|box|bar)\b/.test(f.phrase);
 // A current prepared field also allows unfamiliar elliptical instructions without
 // a keyword match. The classifier may choose conversation or seek clarification.
 const activeDraft=follows&&state.stage==='prepared';
 if(!choose||text.length>350||(!contextual&&!activeDraft))return null;
 if(/^(?:hi|hello|thanks|yes|no|hmm+|okay|ok|what do you mean)$/.test(f.phrase))return null;
 if(/^(?:open|close|save|make|create|draft|write|translate|calculate|recommend|explain|teach|define|switch|new topic|tell me (?:a |about ))\b/.test(f.phrase))return null;
 // Generic page requests are already handled by the read-only page resolver.
 if(/^(?:check|recheck|inspect|show|read|display|look again)\b/.test(f.phrase) && !/\b(?:would|might|come|comes|comes back|turns up)\b/.test(f.phrase))return null;
 if(/^(?:tell me about|what did (?:it|chatgpt) say|what (?:can|could|should|would) (?:you|i)|is (?:it|this|that) (?:true|correct))\b/.test(f.phrase))return null;
 const questionOnly=/^(?:is|are|have|has|was|were|did|do you know)\b/.test(f.phrase);
 if(/^(?:i (?:am|like|think|prefer|remember)|that is|it is|this is|thanks|thank you)\b/.test(f.phrase))return null;
 const directive=Boolean(f.verb)||/^(?:lets|go|proceed|continue|do|carry|give|bring|put|take|kick|fire|pull|use|find|see|could we|id like|i want)\b/.test(f.phrase)||/^(?:can|could|would|will) (?:you|u)\b/i.test(normalize(text))||/^(?:what|which) (?:comes|turns|shows) up/.test(f.phrase);
 const options=availableChoices(state,!questionOnly&&directive);
 const choice=await choose(options,{site:siteName(state.host),query:state.query.slice(0,220),stage:state.stage});
 if(!Object.hasOwn(options,choice))return clarifySearch(state);
 if(choice==='submit_draft')return submitPlan(state);
 if(choice==='inspect_search')return readPlan(state);
 if(choice==='search_status')return {reply:searchStatus(state)};
 if(choice==='clarify'||choice==='chat'&&f.verb&&novelReference)return clarifySearch(state);
 return {chat:true};
}

function ungroundedSearchWording(reply,userText){
 if(/^\s*(?:(?:please|can (?:you|u)|could (?:you|u))\s+)*(?:draft|write|rewrite|translate|quote|roleplay|repeat|paraphrase)\b/i.test(userText))return false;
 const s=String(reply||'').replace(/[’]/g,"'").trim();
 return /(?:^|[.!?]\s+)(?:(?:sure|okay|ok|yes|certainly|of course|alright|done)[!,.\s]+)*(?:let me (?:search|look (?:that|it) up)|i(?:'ll| will| am going to|'m going to) (?:search|look (?:it|that) up)|i(?: have|'ve)? (?:already |just |actually )?(?:searched|looked (?:it|that) up|ran the search|submitted the search)|i(?: am|'m) (?:now )?searching (?:the web|google|for)|searching (?:google|the web) now)\b/i.test(s);
}
module.exports={resolveSearchTurn,searchStatus,availableChoices,wantsSearchMemory,ungroundedSearchWording,normalize};
