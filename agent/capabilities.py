"""Registry discovery is not authorization. Bind the legacy Engine plan boundary."""
import hashlib,json
from pathlib import Path
from .task_records import sync_task_record
ROOT=Path(__file__).resolve().parents[1]

def registry_snapshot(path=None,channel='assistant_tasks'):
    raw=Path(path or ROOT/'tool-registry.json').read_bytes()
    data=json.loads(raw)
    if not isinstance(data,dict) or not isinstance(data.get('version'),str) or not isinstance(data.get('operations'),list) or not data['operations'] or not isinstance(data.get('tools'),list):raise ValueError('INVALID_CAPABILITY_REGISTRY: Registry structure is missing.')
    operations=data['operations']
    if not all(isinstance(op,dict) for op in operations):raise ValueError('INVALID_CAPABILITY_REGISTRY: Operation object required.')
    names=[op.get('name') for op in operations]
    if len(names)!=len(set(names)) or any(not isinstance(name,str) or not name for name in names):raise ValueError('INVALID_CAPABILITY_REGISTRY: Duplicate or missing operation names.')
    rows=[]
    for op in operations:
        c=op.get('contract') or {}
        if c.get('schema_version')!=1 or c.get('executor')!='engine_plan' or c.get('channels')!=['assistant_tasks'] or c.get('effect') not in ('read','adapter_effect_requires_legacy_checks') or c.get('target_scope') not in ('workspace','browser_profile_and_target','desktop_target','legacy_adapter_target') or c.get('permission_boundary')!='existing_plan_preflight_and_adapter_policy' or c.get('verification')!='recorded_adapter_postcondition' or c.get('availability')!='not_checked':
            raise ValueError('INVALID_CAPABILITY_REGISTRY: Missing or incompatible operation contract.')
        rows.append({'id':op['name'],'registered':True,'planner_exposed':op.get('exposed') is True,'channel_eligible':channel in c['channels'],'availability':'not_checked','permission':'not_checked','execution_authorized':False,'contract':c})
    return {'schema_version':1,'registry_version':data.get('version'),'registry_sha256':hashlib.sha256(raw).hexdigest(),'channel':channel,'execution_authorized':False,'operations':rows,'top_level_tool_count':len(data.get('tools',[])),'coverage':'Engine plan operations only; separate top-level/live routes retain their existing policies.'}

def _plan_binding(task,snapshot,channel):
    record=sync_task_record(task)
    by_name={op['id']:op for op in snapshot['operations']}
    for step in task.get('plan',{}).get('steps',[]):
        op=by_name.get(step.get('tool'))
        if not op:raise ValueError('UNKNOWN_CAPABILITY: Operation is not registered.')
        if not op['channel_eligible']:raise ValueError('CAPABILITY_CHANNEL_BLOCKED: This channel cannot execute a plan.')
    if channel!='assistant_tasks':raise ValueError('CAPABILITY_CHANNEL_BLOCKED: This channel cannot execute a plan.')
    return {'schema_version':1,'revision_id':record['revision_id'],'plan_fingerprint':record['revisions'][-1]['fingerprint'],'registry_sha256':snapshot['registry_sha256'],'channel':channel,'permission_basis':'existing_engine_start_and_adapter_checks','execution_authorized':False}

def plan_admission(task,channel='assistant_tasks',path=None):
    return _plan_binding(task,registry_snapshot(path,channel),channel)

def validate_step_binding(task,index,path=None):
    snapshot=registry_snapshot(path)
    current=_plan_binding(task,snapshot,'assistant_tasks');receipt=(task.get('start_receipt') or {}).get('capability_binding')
    if not isinstance(receipt,dict):raise ValueError('CAPABILITY_BINDING_MISSING: A fresh Engine start is required.')
    if receipt.get('registry_sha256')!=current['registry_sha256']:raise ValueError('CAPABILITY_REGISTRY_CHANGED: Registry changed after plan admission; no next step dispatched.')
    if any(receipt.get(k)!=current[k] for k in ('revision_id','plan_fingerprint','channel')):raise ValueError('STALE_TASK_REVISION: Goal, plan or channel changed after admission; no next step dispatched.')
    steps=task.get('plan',{}).get('steps',[])
    if type(index) is not int or not 0<=index<len(steps):raise ValueError('INVALID_OPERATION_INDEX: No such step.')
    op=next(o for o in snapshot['operations'] if o['id']==steps[index]['tool'])
    return {'capability_id':op['id'],'revision_id':current['revision_id'],'registry_sha256':current['registry_sha256'],'target_scope':op['contract']['target_scope'],'account_scope':'not_checked','permission_basis':current['permission_basis'],'execution_authorized':False}
