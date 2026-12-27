// Reconstruction v1 boundary contracts. Admission validation only; not wired to legacy runtime.
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(v);
const nonempty=v=>typeof v==='string'&&v.trim().length>0;
function validate(kind,v){
 const errors=[];const check=(ok,msg)=>{if(!ok)errors.push(msg);};
 if(!v||typeof v!=='object'||Array.isArray(v))return {valid:false,errors:['object required']};
 check(v.schema_version===1,'schema_version must be 1');
 for(const k of ['event_id','session_id','chat_id','turn_id'])check(token(v[k]),k+' required');
 if(kind==='turn'){
  check(nonempty(v.text),'complete text required');check(['text','speech'].includes(v.input_source),'input source required');
  check(['final','needs_clarification'].includes(v.transcript_state),'transcript state required');
 }else if(kind==='decision'){
  check(['answer','clarify','propose_task','continue_task','cancel_task'].includes(v.mode),'decision mode required');
  check(Array.isArray(v.capability_ids)&&v.capability_ids.every(token),'capability IDs required');
  check(v.authorization===false,'model decision cannot grant authorization');
  if(['continue_task','cancel_task'].includes(v.mode))check(token(v.task_id),'existing task required');
 }else if(kind==='task'){
  for(const k of ['task_id','origin_turn_id','revision_id'])check(token(v[k]),k+' required');
  check(nonempty(v.goal),'goal required');check(['queued','running','waiting','blocked','cancelled','succeeded','failed','uncertain'].includes(v.state),'task state required');
  check(Array.isArray(v.checkpoints),'checkpoint list required');
 }else if(kind==='action'){
  for(const k of ['task_id','origin_turn_id','revision_id','operation_id','capability_id','target_id','account_scope'])check(token(v[k]),k+' required');
  check(['read','write','external_send','destructive'].includes(v.effect),'effect required');
  check(v.permission_checked===true,'permission check required');
  if(v.effect!=='read')check(token(v.authorization_ref),'authorization reference required');
 }else if(kind==='outcome'){
  for(const k of ['task_id','origin_turn_id','revision_id','operation_id'])check(token(v[k]),k+' required');
  check(['observed','verified','blocked','failed','uncertain'].includes(v.status),'outcome status required');
  check(Array.isArray(v.evidence_ids)&&v.evidence_ids.every(token),'evidence IDs required');
  if(v.status==='verified')check(v.evidence_ids?.length>0&&v.requested_satisfied===true,'verified requires evidence and satisfied outcome');
  if(['blocked','failed','uncertain'].includes(v.status))check(token(v.reason_code),'failure reason required');
 }else if(kind==='delivery'){
  check(nonempty(v.text),'reply text required');check(['pending','playing','completed','failed','not_requested'].includes(v.audio_status),'audio status required');
  check(['answer','clarification','progress','result','limitation'].includes(v.purpose),'delivery purpose required');
  check(typeof v.task_success==='boolean','task success must be explicit');
  if(v.task_success)check(token(v.verified_outcome_ref),'success needs verified outcome reference');
 }else errors.push('unknown contract');
 return {valid:errors.length===0,errors};
}
function assertContract(kind,value){const r=validate(kind,value);if(!r.valid)throw Error(kind+': '+r.errors.join('; '));return value;}
module.exports={validate,assertContract};
