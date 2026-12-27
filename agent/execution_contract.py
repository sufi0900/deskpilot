"""F0 shared outcome boundary. Missing verification never implies success."""
VERSION=2

def execution_outcome(result, *, ready=None, evidence=None):
    status=result.get('status')
    uncertain=result.get('reconciliation')=='required' or result.get('task',{}).get('reconciliation')=='required'
    failed=bool(result.get('error')) or status in ('failed','blocked','rejected','cancelled')
    satisfied=result.get('verified') is True and not failed and not uncertain
    reconciliation='not_required' if satisfied else 'required'
    return {
        'contract_version':VERSION,
        'requested_satisfied':satisfied,
        'remote_saved':result.get('remote_saved') if type(result.get('remote_saved')) is bool else None,
        'sent':result.get('sent') if type(result.get('sent')) is bool else None,
        'ready_for_next_stage':ready if isinstance(ready,bool) else None,
        'reconciliation':reconciliation,
        'evidence':evidence if evidence is not None else {},
        'interaction_state':'completed' if satisfied else 'uncertain',
        'status':'completed' if satisfied else 'partial',
    }

READ_OPERATIONS={'windows.list','desktop.observe','chrome.observe','chrome.read','assistant.observe','assistant.tabs','browser.tabs','browser.read','pc.inspect','file.read','image.inspect'}
def adapter_outcome(tool,output):
    from .outcomes import evidence_state
    raw=output if isinstance(output,dict) else {}
    state=evidence_state(output)
    nested=raw.get('content',{}) if isinstance(raw.get('content'),dict) else {}
    verified=raw.get('verified') is True or nested.get('verified') is True
    completed=raw.get('completed',[])
    if tool=='pc.files.execute' and raw.get('status')=='completed' and isinstance(completed,list):
        verified=bool(completed) and len(completed)==raw.get('total') and all(x.get('verified') is True for x in completed)
    if tool in READ_OPERATIONS:
        verified=isinstance(output,dict) and state=='completed'
    result={**raw,'verified':verified}
    if state=='failed':result['status']='failed'
    contract=execution_outcome(result,ready=raw.get('submission_ready'),evidence={'tool':tool,'kind':'observation' if tool in READ_OPERATIONS else 'postcondition','verified':verified})
    contract['legacy_state']=state
    return contract
