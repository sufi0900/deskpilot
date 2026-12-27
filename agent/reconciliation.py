"""Review saved effects; an owner decision never manufactures verification."""
import hashlib,json

ELIGIBLE={'interrupted','dispatched','cancelled','failed','partial'}

def reconciliation_view(task):
    snapshot=hashlib.sha256(json.dumps(task,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()
    record=task['task_record']
    last=(task.get('recovery_decisions') or [None])[-1]
    eligible=task['status'] in ELIGIBLE and not (last and last.get('decision')=='abandon' and last.get('revision_id')==record['revision_id'])
    operations=[{'operation_id':o.get('operation_id'),'step_index':o.get('step_index'),'state':o['state'],'evidence_ref':o.get('evidence_ref')} for o in record['outcome']['operations']]
    return {'schema_version':1,'task_id':task['id'],'revision_id':record['revision_id'],'snapshot':snapshot,'status':task['status'],'eligible':eligible,'verified_steps':record['progress']['verified_steps'],'operations':operations,'uncertain_effects_remain':record['reconciliation_required'],'last_decision':last,'available_decisions':['hold','abandon'] if eligible else [],'execution_authorized':False,'note':'Saved evidence only; current browser, account and filesystem state have not been re-observed. Decisions do not verify or undo effects.'}

def apply_reconciliation(task,*,snapshot,decision,recorded_at):
    view=reconciliation_view(task)
    if not view['eligible']:raise ValueError('RECONCILIATION_NOT_ELIGIBLE: Only stopped, failed or interrupted tasks can be reviewed.')
    if not isinstance(snapshot,str) or snapshot!=view['snapshot']:raise ValueError('STALE_RECONCILIATION: Task changed; refresh the review before recording a decision.')
    if decision not in ('hold','abandon'):raise ValueError('INVALID_RECOVERY_DECISION: Choose hold or abandon. Replay and automatic resume are not supported.')
    receipt={'decision':decision,'revision_id':view['revision_id'],'reviewed_snapshot':snapshot,'recorded_at':recorded_at,'source':'owner_tasks_ui','execution_authorized':False,'effects_rolled_back':False,'uncertain_effects_remain':view['uncertain_effects_remain']}
    task.setdefault('recovery_decisions',[]).append(receipt)
    if decision=='abandon':
        task['status']='cancelled';task['result']='Task closed without replay. Existing effects and uncertainty are retained.'
    return receipt
