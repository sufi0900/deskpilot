// U7 Authenticated Browser & Service Workflows
// Account-bound actions, human-verification handoffs (CAPTCHA/2FA),
// separated draft/publish lifecycle, and external write reconciliation.

function validateAccountBinding({requestedAccount=null, observedAccount=null, profile=null}={}){
 if(!requestedAccount||!observedAccount){
  return {valid:true,matched:false,profile:profile||'AgentControlProfile',note:'No explicit account constraint; proceeding under isolated profile.'};
 }
 const req=String(requestedAccount).trim().toLowerCase();
 const obs=String(observedAccount).trim().toLowerCase();
 if(req!==obs){
  return {
   valid:false,
   matched:false,
   error_code:'ACCOUNT_MISMATCH',
   message:`Target account mismatch: requested "${requestedAccount}" but currently observed "${observedAccount}". Action cancelled to prevent cross-account writes.`
  };
 }
 return {valid:true,matched:true,account:obs,profile:profile||'AgentControlProfile'};
}

function createHandoffChallenge({
 taskId=null,
 challengeType='captcha_or_2fa',
 reason='Human verification required by destination service',
 url='',
 instructions='Complete the verification challenge in the browser window, then click Continue to resume your task.'
}={}){
 return {
  task_id:taskId,
  status:'waiting_for_user',
  challenge_type:challengeType,
  reason,
  url,
  instructions,
  created_at:new Date().toISOString(),
  requires_fresh_observation_on_resume:true,
  execution_authorized:false
 };
}

function reconcileExternalWrite({stepIndex=0, expectedTarget='', observedTarget='', priorDraftId=null, currentDrafts=[]}={}){
 if(priorDraftId){
  const found=currentDrafts.some(d=>d.id===priorDraftId||d.draft_id===priorDraftId);
  if(found){
   return {
    state:'verified',
    reconciliation:'succeeded',
    step_index:stepIndex,
    message:`Prior write landed successfully (Draft ID: ${priorDraftId}). No duplicate write will be dispatched.`
   };
  }
 }
 if(expectedTarget&&observedTarget&&expectedTarget.trim().toLowerCase()===observedTarget.trim().toLowerCase()){
  return {
   state:'verified',
   reconciliation:'succeeded',
   step_index:stepIndex,
   message:`Destination state verified at "${expectedTarget}". No retry needed.`
  };
 }
 return {
  state:'uncertain',
  reconciliation:'manual_review_required',
  step_index:stepIndex,
  message:'External write could not be confirmed automatically. Review destination state before continuing.'
 };
}

module.exports={
 validateAccountBinding,
 createHandoffChallenge,
 reconcileExternalWrite
};
