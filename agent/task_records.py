"""U2.1 additive task record, persisted in the existing task row.

Records describe legacy execution evidence. They never authorize tools or replay.
"""
import hashlib,json

def sync_task_record(task):
    old=task.get('task_record') or {}
    if old and old.get('schema_version')!=1:
        raise ValueError('Unsupported task record schema; existing task was not overwritten.')
    goal=json.loads(json.dumps({'text':task.get('prompt',''),'plan':task.get('plan',{})}))
    fingerprint=hashlib.sha256(json.dumps(goal,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()
    revisions=list(old.get('revisions',[]))
    if not revisions or revisions[-1].get('fingerprint')!=fingerprint:
        number=(revisions[-1]['number']+1) if revisions else 1
        revisions.append({'number':number,'id':f"{task['id']}:r{number}",'fingerprint':fingerprint,'goal':goal['text'],'plan':goal['plan']})
    revision=revisions[-1]
    outcomes=[];verified=set()
    for index,item in enumerate(task.get('log',[])):
        contract=(item.get('output') or {}).get('execution_contract',{}) if isinstance(item.get('output'),dict) else {}
        if not isinstance(contract,dict):contract={}
        evidence=contract.get('evidence')
        if not isinstance(evidence,dict):evidence={}
        bound=item.get('revision_id')==revision['id']
        known_revision=item.get('revision_id') in {r['id'] for r in revisions}
        proven=known_revision and item.get('status')=='completed' and contract.get('requested_satisfied') is True and evidence.get('verified') is True
        state='verified' if proven else 'uncertain' if item.get('status') in ('running','completed','uncertain','dispatched') else 'failed' if item.get('status')=='failed' else 'unknown'
        step=item.get('step_index')
        if proven and bound and type(step) is int and 0<=step<len(goal['plan'].get('steps',[])):verified.add(step)
        outcomes.append({'operation_id':item.get('action_id'),'revision_id':item.get('revision_id'),'step_index':step,'state':state,'evidence_ref':f"task:{task['id']}/log/{index}/output" if proven else None})
    total=len(goal['plan'].get('steps',[]));status=task.get('status')
    state={'review':'waiting','unsupported':'blocked','running':'running','waiting':'waiting','cancelled':'cancelled','failed':'failed','interrupted':'uncertain','dispatched':'uncertain','partial':'uncertain','planning':'queued'}.get(status,'uncertain')
    satisfied=status=='completed' and task.get('cancellation_requested_at') is None and total>0 and len(verified)==total and task.get('reconciliation')!='required' and not any(o['state']=='uncertain' for o in outcomes)
    if status=='completed':state='succeeded' if satisfied else 'uncertain'
    receipt=task.get('start_receipt')
    authorization={'state':'not_recorded','execution_authorized':False,'note':'Task records do not grant permission; legacy execution/policy checks remain responsible.'}
    if isinstance(receipt,dict):authorization.update(state='legacy_start_boundary_recorded' if receipt.get('revision_id')==revision['id'] else 'stale_revision',revision_id=receipt.get('revision_id'),source=receipt.get('source'))
    task['task_record']={'schema_version':1,'task_id':task['id'],'goal':goal['text'],'parent_task_id':task.get('parent_goal_id'),'origin':{k:task.get(k) for k in ('chat_id','session_id','turn_id','tool_call_id','request_id')},'revision_id':revision['id'],'revisions':revisions,'state':state,'legacy_status':status,'authorization':authorization,'progress':{'verified_steps':len(verified),'total_steps':total,'legacy_checkpoint':task.get('checkpoint',0)},'cancellation':{'requested':status=='cancelled' or task.get('cancellation_requested_at') is not None,'effects_rolled_back':False},'outcome':{'requested_satisfied':satisfied,'state':'verified' if satisfied else 'uncertain' if outcomes or status in ('completed','interrupted','dispatched') else 'not_verified','operations':outcomes},'reconciliation_required':task.get('reconciliation')=='required' or any(o['state']=='uncertain' for o in outcomes)}
    decisions=task.get('recovery_decisions') or []
    if decisions:task['task_record']['recovery']={k:decisions[-1].get(k) for k in ('decision','revision_id','recorded_at','uncertain_effects_remain')}
    return task['task_record']


def task_record_context(record):
    """Small model-facing summary; full revision plans remain in durable storage."""
    if not record:return None
    summary={k:record.get(k) for k in ('schema_version','task_id','revision_id','state','progress','cancellation','reconciliation_required','recovery')}
    summary['outcome']={k:record.get('outcome',{}).get(k) for k in ('state','requested_satisfied')}
    summary['authorization']={'state':record.get('authorization',{}).get('state'),'execution_authorized':False}
    return summary
