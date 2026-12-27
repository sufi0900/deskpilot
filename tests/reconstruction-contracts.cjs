const assert=require('node:assert/strict');const {validate,assertContract}=require('../contracts/agent-contracts.cjs');
const base={schema_version:1,event_id:'e1',session_id:'s1',chat_id:'c1',turn_id:'t1'};
const samples={turn:{text:'Open a browser tab.',input_source:'text',transcript_state:'final'},decision:{mode:'answer',capability_ids:[],authorization:false},task:{task_id:'task1',origin_turn_id:'t1',revision_id:'r1',goal:'Research a keyword',state:'waiting',checkpoints:[]},action:{task_id:'task1',origin_turn_id:'t1',revision_id:'r1',operation_id:'o1',capability_id:'browser.read',target_id:'tab1',account_scope:'account1',effect:'read',permission_checked:true},outcome:{task_id:'task1',origin_turn_id:'t1',revision_id:'r1',operation_id:'o1',status:'verified',evidence_ids:['evidence1'],requested_satisfied:true},delivery:{text:'The result is ready.',purpose:'result',audio_status:'failed',task_success:true,verified_outcome_ref:'outcome1'}};
for(const [k,v]of Object.entries(samples)){assertContract(k,{...base,...v});assert(!validate(k,{...base,...v,session_id:null}).valid);}
assert(!validate('decision',{...base,...samples.decision,authorization:true}).valid);
assert(!validate('action',{...base,...samples.action,effect:'external_send'}).valid);
assert(!validate('action',{...base,...samples.action,permission_checked:false}).valid);
assert(!validate('outcome',{...base,...samples.outcome,evidence_ids:[]}).valid);
assert(!validate('outcome',{...base,...samples.outcome,status:'uncertain',reason_code:null}).valid);
assert(!validate('delivery',{...base,...samples.delivery,verified_outcome_ref:null}).valid);
assert(!validate('turn',{...base,...samples.turn,text:' '}).valid);assert(!validate('unknown',base).valid);
console.log('Six boundary contracts: identity, authorization, evidence and delivery separation passed. Runtime enforcement not claimed.');
