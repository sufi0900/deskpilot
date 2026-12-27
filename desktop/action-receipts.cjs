// Action reports are receipts, not model-generated claims. Reads never prove a write.
const readOnly=/^(inspect_|read_|find_|list_|record_|screen_snapshot$|capture_screenshot$)/;
const nonActionTools=new Set(['publish_assistant_text','search_task_knowledge','classify_owner_turn','discover_tools']);
function mutation(name){return !nonActionTools.has(name)&&!readOnly.test(name)&&!['approve_plan','discover_tools','set_current_goal','workspace_state','ask_owner_question'].includes(name);}
function receipt(name,r){
 // A delivery/retrieval receipt never verifies or invalidates a PC action.
 if(nonActionTools.has(name))return null;
 if(r.status_only)return {message:r.message,verified:false,informational:true,observationOnly:true};
 if(r.errorCode==='HUMAN_VERIFICATION_REQUIRED'||/^HUMAN_VERIFICATION_REQUIRED:/.test(r.error||''))return {message:r.message||'This page needs human verification. Please complete the check in your browser, then tell me to continue.',verified:false,question:true};
 if(['INTENT_REQUIRED','TURN_INTENT_REQUIRED','TURN_NOT_ACTION'].includes(r.errorCode))return null;
 if(name==='report_browser_result'&&r.result_observed&&r.verified&&['fresh_page_excerpts','fresh_table_row','fresh_no_results'].includes(r.evidence?.kind))return {message:r.message,speechText:r.speech_text,verified:false,informational:true,observationOnly:true};
 if(name==='wait_browser_result'&&r.condition_met)return {message:r.message,speechText:r.speech_text,verified:false,informational:true,observationOnly:true,reportComplete:r.result_complete===true};
 if(name==='navigate_browser'&&r.status==='observed')return {message:r.message,verified:false,informational:true};
 if(r.question&&['waiting','waiting_for_owner'].includes(r.interaction_state||r.status))return {message:r.question,verified:false,question:true};
 if(r.permission_only)return r.question?{message:r.question,verified:false,question:true}:{message:r.message,verified:false,informational:true};
 if(!mutation(name)&&!r.error&&!r.errorCode&&!['failed','blocked','uncertain'].includes(r.status||r.task?.status))return null;
 const state=r.interaction_state||r.status||r.task?.status;
 const verified=r.requested_satisfied!==false&&(r.verified===true||r.requested_satisfied===true);
 if(r.error||r.errorCode||['failed','blocked','partial','uncertain','cancelled'].includes(state)){const code=r.errorCode||r.task?.error_code||(/^([A-Z_]+):/.exec(String(r.error||''))||[])[1];const practical={BROWSER_CONTROL_REQUIRED:'Tab control is off in the selected extension. Please enable it there; website interaction permission alone does not enable tab control.',ADAPTER_UPDATE_REQUIRED:'The connected extension needs updating. Reload PC Voice Agent Tabs in the browser, then refresh its connection.',PAGE_UNAVAILABLE:'The selected page became unavailable. I need a fresh page inspection before continuing.',HOST_PERMISSION_REQUIRED:'Chrome has not allowed access to this website yet. Please allow site access in the extension or Chrome settings, then I can continue.',PERMISSION_REQUIRED:'I couldn’t continue because browser interaction is not enabled. Please enable it for the selected connection or website, then tell me to continue.',BROWSER_DISCONNECTED:'The selected browser connection is unavailable. I have not switched to another account or repeated the action.',HUMAN_VERIFICATION_REQUIRED:'This page needs human verification. Please complete the check in your browser, then tell me to continue.',RESULT_NOT_GROUNDED:'The page text did not match the result I was about to report. I need to read it again.',RESULT_WAIT_TIMEOUT:'The result is taking longer than expected. I have not submitted the request again.',INPUT_VALIDATION:'The website rejected the field value. I need to check the input before continuing.',STALE_EDITOR:'The field reference changed. I need a fresh inspection before continuing.',INVALID_TARGET:'I couldn’t identify the requested control precisely. I need to inspect the page again.'};return {message:r.message||practical[code]||(r.error?String(r.error).replace(/^[A-Z_]+:\s*/,'').slice(0,400):null)||(r.task?.error?'The last step stopped: '+String(r.task.error).slice(0,300):'I do not have a confirmed outcome for this action. The task record does not include a more specific cause yet.'),verified:false};}
 if(verified&&['completed','verified',undefined].includes(state))return {message:r.message||(name==='close_browser_tab'&&r.content?.absent_after?'I closed the selected tab and confirmed it is no longer present.':(['select_browser_target','select_browser_tab','manage_browser_tab'].includes(name)?'That browser tab is ready.':'Done—the requested change is verified.')),verified:true};
 return {message:'The request was sent, but I haven’t verified that it finished. I won’t repeat it automatically.',verified:false};
}
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function matching(text,expected){return norm(text)===norm(expected);}
function actionRequest(text){return /\b(close|open|update|edit|remove|erase|delete|compose|fill|type|click|reload|refresh|save|move|rename)\b|بند|کھول|اپڈیٹ|کلوز|لکھ|हटा|खोल|क्लोज|बंद|लिख|अपडेट/iu.test(text||'');}
function completionClaim(text){return /\b(i (?:have|’ve|'ve) (?:already |just )?(?:closed|opened|updated|edited|removed|deleted|saved|moved|renamed|clicked|typed|filled|reloaded|refreshed)|i closed|i updated|done|completed|now only|successfully)\b|کر دیا|کر دی|کردیا|کر چکا|کردی|हो गया|कर दिया/iu.test(text||'');}
// The presence of an action word in a question or non-action turn is not evidence that work was requested.
function unsupportedCompletion(c){
 if(c?.turnDecision&&c.turnDecision.turn===c.inputTurn&&c.turnDecision.kind!=='action')return false;
 const reply=c.replyText||'';
 const past=/\bi(?: have|['’]ve)? (?:already |just )?(?:closed|opened|updated|edited|removed|deleted|saved|moved|renamed|clicked|typed|filled|reloaded|refreshed)\b/iu.test(reply);
 return past||completionClaim(reply)&&(actionRequest(c.input)||actionRequest(reply));
}
function finalReceipt(c){return c.statusReport?.message||c.actionReceipt?.message||(unsupportedCompletion(c)?'I haven’t verified a completed PC action for this request yet.':null);}

function merge(previous,next){
 if(next.question||next.observationOnly)return next;
 if(next.informational)return previous&&!previous.question&&!previous.informational?previous:next;
 if(!previous||previous.question)return {...next,verifiedCount:next.verified?1:0,unverifiedCount:next.verified?0:1};
 const verifiedCount=(previous.verifiedCount??(previous.verified?1:0))+(next.verified?1:0),unverifiedCount=(previous.unverifiedCount??(previous.verified?0:1))+(next.verified?0:1);
 return {verified:unverifiedCount===0,verifiedCount,unverifiedCount,message:unverifiedCount?(next.verified?'Part of that request is still unfinished. '+(previous.problem||previous.message):next.message):next.message,problem:next.verified?previous.problem:next.message};
}
module.exports={mutation,receipt,matching,finalReceipt,merge};
