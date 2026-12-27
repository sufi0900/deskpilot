const {isCloseTabCommand,isUnrequestedActionComplaint,isNextStepInquiry,isBareBrowserCapabilityQuestion}=require('./intent-kb.cjs');
// References come from this chat's action journal. A user update authorizes a read;
// only a fresh observation establishes what the page currently shows.
function words(value){
 return String(value||'').normalize('NFKC').toLowerCase().replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

function inspectedPagePlan(focus){
 return {kind:'sequence',inspectPage:true,steps:[{action:'inspect_task_page',source_task_id:focus.task_id,...(focus.delivery?.requested_send&&focus.delivery.anchor?{check_outcome:true}:{})}]};
}

function describeDelivery(result,label,checking=false){
 const state=result.submission_status;
 if(state!=='confirmed'&&state!=='visible_pair'){
  return 'I '+(checking?'checked the original conversation':'entered the message in ChatGPT')+', but couldn’t verify that it was posted. I didn’t send it again.';
 }
 const lead=checking||state==='visible_pair'?'I found '+label+' in the ChatGPT conversation.':'I sent '+label+' in the ChatGPT tab.';
 const body=String(result.reply_text||'').trim();
 if(!body)return lead+' A reply wasn’t visible when I checked.';
 const quoted=body.slice(0,1100).replace(/([\\`*_\[\]<>#|])/g,'\\$1').split(/\n/).map(line=>'> '+line).join('\n');
 const intro=result.reply_state==='partial'?'The reply visible so far':body.length>1100||result.reply_truncated?'The reply begins':'ChatGPT replied';
 return lead+' '+intro+':\n\n'+quoted+(body.length>1100||result.reply_truncated?'…':'');
}

function deliveryReport(delivery){
 if(!delivery)return 'I have no verified message send for this turn.';
 if(delivery.state==='confirmed')return 'The last verified message to ChatGPT was “'+delivery.text.slice(0,200)+'”. No additional message was sent in this turn.';
 if(delivery.state==='not_sent')return 'The last attempt stopped before sending “'+delivery.text.slice(0,200)+'” to ChatGPT.';
 if(delivery.state==='not_requested')return 'The last message was entered as a draft. It was not submitted.';
 return 'The last submission could not be confirmed. I have not repeated it.';
}

function asksAboutReply(text){
 return /^(?:please )?(?:what (?:does |did |do )?(?:this|that|it|your (?:last |previous )?(?:reply|message|response)) mean(?: exactly)?|what (?:did|do) (?:you|u) mean(?: by (?:that|this|it))?|(?:please )?(?:explain|clarify|rephrase) (?:that|this|your (?:last |previous )?(?:reply|message|response))(?: (?:simply|in (?:plain|simple) (?:english|words)))?)$/.test(words(text).replace(/^(?:can|could|would) (?:you|u) (?:please )?/,''));
}

function searchSite(host){
 return ({'google.com':'Google','bing.com':'Bing','duckduckgo.com':'DuckDuckGo'})[String(host||'').replace(/^www\./,'')];
}

// Keep quotation marks significant: send "the typed msg" supplies literal content.
function draftSendIntent(text){
 if(/["“”‘]/.test(text)||/(?:^|\s)'[^']+'(?:\s|$)/.test(text))return null;
 const s=words(text).replace(/^(?:(?:good|great|yes|ok|okay|so|now|please|plz|just|actually|no|then|i said|i meant|go ahead and|can (?:you|u)|could (?:you|u)) )+/,'');
 const site='(?:the )?(?:already open )?chatgpt(?: com)?(?: tab| composer)?';
 const prefix=new RegExp('^(?:on|in) '+site+' ');
 const suffix=new RegExp(' (?:to|on|in|into) '+site+'$');
 const command=s.replace(/ (?:please|now)$/,'');
 const named=prefix.test(command)||suffix.test(command);
 const action=command.replace(prefix,'').replace(suffix,'');
 if(/^(?:press|hit) (?:the )?(?:enter|return)(?: key)?$/.test(action))return {named,key:true};
 const noun='(?:draft|msg|message|text|headline|prompt)';
 const authored='(?:you|u|i) (?:just |already )?(?:typed|pasted|entered|wrote|prepared)';
 const box='(?:in (?:the|that) (?:message |chat )?(?:box|field|composer))';
 const ref='(?:it|this|that|(?:the |that |this |my |your )?(?:(?:already |just )?(?:typed|pasted|entered|prepared|drafted|unsent|existing|current|same) )?'+noun+'(?: (?:'+authored+'|'+box+'))?|(?:what|whatever) (?:'+authored+'|is '+box+')|whats '+box+')';
 if(new RegExp('^(?:send|submit|post)(?: (?:it )?'+ref+')?$').test(action))return {named,submit:action.startsWith('submit')};
 return null;
}

function draftContinuation(text,focus,composer,topicShift=false){
 const intent=draftSendIntent(text);
 if(!intent)return null;
 if(intent.key&&!intent.named&&!focus?.delivery)return null;
 if(intent.submit&&!intent.named&&!focus?.delivery && (focus?.search_draft||focus?.search_query))return null;
 const target=composer||focus;
 if(!target?.delivery || (!intent.named && (topicShift||focus?.task_id!==target.task_id))){
  return {reply:'Which draft should I send, and where?'};
 }
 const delivery=target.delivery;
 if(delivery.state==='not_requested' && delivery.draft_ref && target.task_id){
  return {plan:{kind:'sequence',steps:[{action:'chatgpt_prompt',draft_task_id:target.task_id,submit:true}]}};
 }
 if(delivery.requested_send && delivery.anchor && target.page_ref)return {plan:inspectedPagePlan(target)};
 if(delivery.requested_send)return {reply:deliveryReport(delivery)};
 return {reply:'I couldn’t identify a verified draft in the ChatGPT message box. Which message should I use?'};
}

// An unfamiliar object description can be interpreted by the selected model,
// but it never gets to supply the message body, tab, or task ID.
function refersToDraft(text){
 if(/["“”‘]|(?:^|\s)'[^']+'/.test(text))return false;
 const object=words(text).replace(/^(?:(?:now|just|plz|please|good|okay|i said|go ahead and|could you|can you|can u) )*(?:send|deliver|post|submit|dispatch|fire) /,'')
  .replace(/ (?:on|in|into|to) (?:the )?chatgpt(?: com)?(?: tab)?$/,'');
 const noun='(?:words|wording|draft|contents|message|msg|text|prompt|one)';
 const location='(?:in|inside|of) (?:the |that |this )?(?:(?:chat|message|text|input) )?(?:box|field|composer)';
 const description='(?:(?:currently |still )?(?:sitting |waiting |ready )?'+location+'|(?:that |which )?(?:(?:i|you|u|we) )?(?:just |already )?(?:typed|entered|wrote|pasted|prepared)(?: earlier| there)?)';
 return new RegExp('^(?:(?:the|those|these|that|this|my|your) )?(?:'+noun+' '+description+'|(?:typed|prepared|existing|unsent|current|pasted) '+noun+'|(?:what|whatever) '+description+')$').test(object);
}

async function resolveComposerTurn({text,focus,composer,history,choose}){
 if(isCloseTabCommand(text)||isUnrequestedActionComplaint(text)||isNextStepInquiry(text)||isBareBrowserCapabilityQuestion(text))return null;
 if(!composer?.delivery?.draft_ref||!refersToDraft(text)||/["“”]|(?:^|\s)'[^']+'/.test(text))return null;
 const s=words(text);
 if(!/^(?:(?:now|please|plz|just|okay|good|go ahead and|could you|can u|can you|i said) )*(?:send|submit|deliver|post|dispatch|fire)\b/.test(s)||
    /\b(?:dont|not|never|if|unless|without|except|instead|or|copy|search|email|slack|whatsapp)\b/.test(s))return null;
 // An explicitly named different destination always wins.
 if(/\b(?:to|onto|on|into) (?!the chatgpt\b|chatgpt\b)/.test(s))return null;
 const named=/\bchatgpt\b/.test(s);
 const target=draftContinuation(named?'send the draft to ChatGPT':'send it',focus,composer,hasTopicShift(history,composer.task_id));
 if(!target?.plan)return target;
 const choices={submit_draft:'Submit the existing, unchanged composer text.',clarify:'The reference or permission to send is unclear.',chat:'The user is only discussing the draft.'};
 const choice=await choose(choices,{site:'ChatGPT',stage:'draft',preview:composer.delivery.text.slice(0,140)});
 if(choice==='submit_draft')return target;
 if(choice==='chat')return {chat:true};
 return {reply:'Do you mean the ChatGPT draft beginning “'+composer.delivery.text.slice(0,100)+'”?'};
}

function hasTopicShift(history,taskId){
 const receipt=history.findLastIndex(m=>m.role==='assistant'&&m.execution_receipt?.task_id===taskId);
 return history.slice(receipt<0?-6:receipt+1).some(m=>m.role==='user' && !asksAboutReply(m.text) &&
  /^(?:new topic|switch topics|unrelated|instead tell me|(?:please )?(?:explain|write|draft|compose|translate|summarize) |what is |how (?:do|does) )/i.test(m.text?.trim()||''));
}

function resolveRecordedTurn(text,focus,history=[],composer=null){
 if(isCloseTabCommand(text)||isUnrequestedActionComplaint(text)||isNextStepInquiry(text)||isBareBrowserCapabilityQuestion(text))return null;
 if(!focus)return draftContinuation(text,focus,composer);
 const delivery=focus.delivery;
 const s=words(text);
 const last=history.at(-1);
 const page=focus.page_ref;
 const site=searchSite(page?.host)||page?.host;
 if(asksAboutReply(text) && last?.role==='assistant' && last.execution_receipt?.task_id===focus.task_id){
  if(page?.gate && site)return {reply:site+' asked you to confirm you’re human before showing the page. That was where the task stopped. Complete the check in that tab, then I can read what appears.'};
  if(delivery?.requested_send)return {reply:deliveryReport(delivery)};
  if(focus.search_draft && site)return {reply:'The text is in the '+site+' search box. It’s ready to search when you press Enter.'};
 }
 // Generic demonstratives should not jump back over an intervening change of subject.
 const topicShift=hasTopicShift(history,focus.task_id);
 const draft=draftContinuation(text,focus,composer,topicShift);
 if(draft)return draft;
 const checkWords=s.replace(/^(?:(?:ok|okay|please|now|so) )+/,'').replace(/ (?:please|now)$/,'');
 const retryOrCheck=/^(?:try (?:it )?(?:again|agin|agian)|retry|recheck|check again|check (?:it|that) again|give it another (?:try|look)|did (?:it|that) go through)$/.test(checkWords);
 const asksForAnswer=/^(?:did (?:they|it|chatgpt) (?:reply|respond|answer)(?: yet)?|what did (?:it|they|chatgpt) (?:say|reply|respond)(?: with)?|(?:read|show|check)(?: me)? (?:the|its|their) (?:reply|response|answer))$/.test(checkWords);
 if(!topicShift && focus.output_name && focus.task_id && (retryOrCheck||/^(?:verify|check) (?:the |that )?file$/.test(checkWords))){
  return {plan:{kind:'sequence',steps:[{action:'inspect_output',source_task_id:focus.task_id}]}};
 }
 const deliveryCheck=()=>({plan:inspectedPagePlan(focus)});
 if(!topicShift && (retryOrCheck||asksForAnswer) && focus.page_ref && focus.task_id){
  if(delivery?.requested_send && delivery.anchor)return deliveryCheck();
  if(retryOrCheck && !delivery && (focus.search_query||focus.page_ref.gate||focus.status==='partial') && !focus.search_draft)return {plan:inspectedPagePlan(focus)};
 }
 if(!topicShift && (retryOrCheck||asksForAnswer) && delivery?.requested_send && !(delivery.anchor&&focus.page_ref&&focus.task_id)){
  return {reply:delivery.state==='not_sent'?deliveryReport(delivery):'I don’t have enough information to identify the original conversation and verify that send.'};
 }
 if(delivery?.requested_send){
  const retry=/^(?:(?:you|u)\s+can\s+(?:still\s+)?|(?:please\s+)?(?:retry|try again(?: to)?|try to|go ahead and)\s+)(?:send|sending)\s+(.{1,4000})$/is.exec(text.trim());
  if(retry){
   const payload=retry[1].trim().replace(/^["“]|["”]$/g,'');
   if(words(payload)===words(delivery.text)||/^(it|that|the message)$/i.test(payload)){
    // Repeat only a known pre-dispatch failure with a known destination and payload.
    if(delivery.state==='not_sent' && delivery.text && !delivery.draft_task_id)return {plan:{kind:'sequence',steps:[{action:'chatgpt_prompt',text:delivery.text,submit:true}]}};
    if(delivery.anchor && focus.page_ref && focus.task_id && !topicShift && delivery.state!=='confirmed')return deliveryCheck();
    return {reply:deliveryReport(delivery)};
   }
  }
  if(/^(?:any update on (?:the|my) message|did (?:you|u|it) (?:actually )?(?:send(?: it| that| the message)?|go through)|was (?:it|that|the message) (?:sent|delivered)|has it been sent)(?: yet)?$/.test(s))return !topicShift&&delivery.anchor&&focus.page_ref&&focus.task_id?deliveryCheck():{reply:deliveryReport(delivery)};
 }
 if(!focus.page_ref || !focus.task_id)return null;
 const topic=[focus.page_ref.query,focus.search_query,focus.page_ref.title].filter(Boolean);
 const sameEntity=topic.some(t=>words(t)===s&&s.length>=3);
 if(!topicShift && /^(?:(?:no|now|please|then|just|okay|go ahead and) )*(?:(?:press|hit) (?:the )?(?:enter|return)(?: key)?|submit (?:it|the search|that search))(?: now| please)?$/.test(s)){
  if(focus.search_draft)return {plan:{kind:'sequence',steps:[{action:'key',key:'Enter',source_task_id:focus.task_id}]}};
  if(focus.search_query && (focus.page_ref.gate || focus.steps?.at(-1)?.kind==='key'))return {plan:inspectedPagePlan(focus)};
 }
 const siteName=({'news.ycombinator.com':'Hacker News'})[page?.host]||site?.replace(/^www\./,'').split('.')[0];
 if(siteName && !topicShift && (' '+s+' ').includes(' '+words(siteName)+' ') &&
    /\b(?:check|recheck|inspect|read|look|show)\b/.test(s) && /\b(?:tab|page|results?)\b/.test(s) &&
    !/\b(?:dont|not|never|why|new|another|first|second|third|instead)\b/.test(s))return {plan:inspectedPagePlan(focus)};
 if(sameEntity && !topicShift)return {plan:inspectedPagePlan(focus)};
 const prompt=s.replace(/^(?:(?:ok|okay|please|hey|now|so)\s+)+/,'');
 const referential=/^(?:check|recheck|look|inspect|show|read|display|tell me|take a look|look again|have a look)(?:\s+(?:me|at|on|in|it|that|this|again|now|there|please|the|those|current|existing|page|tab|results?|search|what|you|see|is|visible|found|loaded|screen))*$/.test(prompt);
 const inspectMention=/\b(?:show|check|inspect|read|see|display|look at)\b/.test(prompt)&&
  (topic.some(t=>words(t).length>=4&&prompt.includes(words(t)))||/\b(?:current (?:page|tab)|(?:the|those|these|my) (?:search )?results)\b/.test(prompt))&&
  !/\b(?:not|never|dont|why|define|definition|meaning|explain|another|new)\b/.test(prompt);
 if((referential||inspectMention)&&!topicShift && (focus.search_query||focus.page_ref.gate||prompt!=='check'))return {plan:inspectedPagePlan(focus)};
 if(!(focus.page_ref.gate||focus.human_step)||topicShift||/\b(?:dont|do not|never|not yet|if|unless|cant|cannot|didnt|havent|havent yet)\b/.test(s))return null;
 const mentionsGate=/\b(?:human|captcha|recaptcha|ver\w{2,12}tion|verify|login|sign in|logged in|signed in|challenge|check box)\b/.test(s);
 const completion=/\b(?:pas|pass|passed|cleared|completed?|finished|done|solved|approved|verified|logged in|signed in)\b/.test(s);
 const recentDone=/^(?:(?:i|ive|we|weve) (?:told (?:you|u) (?:that )?(?:i |we )?)?(?:(?:have|hve|already|just) )*)?(?:done|finished|completed|solved|cleared)(?: (?:it|that|now|already|please|check|again))*$/.test(s);
 return (completion&&mentionsGate||recentDone)?{plan:inspectedPagePlan(focus)}:null;
}

function summarizePageCheck(result){
 const url=new URL(result.url);
 const site=url.hostname.replace(/^www\./,'');
 const engine=searchSite(site);
 const label=engine||site;
 const actual=engine&&['/search','/','/html/'].includes(url.pathname)?url.searchParams.get('q'):'';
 const expected=result.checked_query||actual||'';
 const gate=result.page_state==='bot_or_verification_gate'||(engine==='Google'&&url.pathname.startsWith('/sorry/'));
 if(gate)return {status:'partial',reply:'I checked the existing '+label+' tab. It still shows the human-verification screen.'};
 const queryText=q=>String(q||'').normalize('NFC').replace(/\s+/g,' ').trim();
 if(expected && (!actual||queryText(actual)!==queryText(expected))){
  return {status:'partial',reply:'I checked the original tab. It currently shows '+(result.title||site)+', and I could not verify results for “'+expected.slice(0,180)+'”.'};
 }
 if(expected){
  const rows=(result.search_results||[]).filter(r=>typeof r.title==='string'&&/^https?:\/\//i.test(r.url)).slice(0,3);
  const heading='I checked the existing tab. ';
  if(!rows.length)return {status:'partial',reply:heading+'The page is for “'+expected.slice(0,180)+'”, but I could not identify any result listings yet.'};
  const entries=rows.map((r,i)=>{
   const title=r.title.replace(/[\[\]\\]/g,'').trim();
   const url=r.url.replace(/\(/g,'%28').replace(/\)/g,'%29').replace(/\s/g,'%20');
   return (i+1)+'. ['+title+']('+url+')'+(r.snippet?' — '+r.snippet.slice(0,170):'');
  });
  return {status:'observed',reply:heading+(result.previously_blocked?'The verification screen is gone. ':'')+'Results for “'+expected.slice(0,180)+'” are visible. Here '+(rows.length===1?'is the first result':'are the first '+rows.length)+':\n\n'+entries.join('\n')};
 }
 const docTitle=result.title&&!/^https?:\/\//i.test(result.title)?result.title:label;
 const sections=[...new Set((result.headings||[]).map(h=>h.title).filter(t=>t&&t!==docTitle&&!/^https?:\/\//i.test(t)))].slice(0,3);
 if(sections.length)return {status:'observed',reply:'I checked “'+docTitle+'”. The page includes '+sections.map(t=>'“'+t+'”').join(', ')+'.'};
 const paragraph=String(result.text||'').split(/\n\s*\n/).map(t=>t.trim()).find(t=>t.length>=35 && /[.!?](?:\s|$)/.test(t)&&!t.includes('http'));
 return {status:paragraph?'observed':'partial',reply:'I checked “'+docTitle+'”. '+(paragraph?paragraph.match(/^.{1,330}?[.!?](?:\s|$)/u)?.[0]?.trim()||paragraph.slice(0,300):'I could read the page title, but couldn’t identify its main content.')};
}
module.exports={describeDelivery,asksAboutReply,deliveryReport,draftSendIntent,refersToDraft,resolveComposerTurn,resolveRecordedTurn,inspectedPagePlan,summarizePageCheck};
