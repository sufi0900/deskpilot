import pytest
from agent.browser_routes import browser_route
from agent.chrome_control import ChromeControl
from agent.outcomes import evidence_state

def state(cap):return {'available':True,'control':True,'tabs':[{'id':7,'windowId':2,'url':'https://example.invalid/','active':True,'capabilities':cap}]}
def test_extension_works_without_api_and_identity_is_preserved():
 s=state({'adapter_version':'0.17.1','reading':True,'interaction':True,'actions':['read','inspect_forms','patch_form']})
 r=browser_route(s,7,'edit');assert r['route']=='personal_extension' and r['tab_id']==7
 assert not r['service_api']['required'] and not r['service_api']['connected']
 s['tabs'][0]['capabilities']['interaction']=False
 assert browser_route(s,7,'edit')['route'] is None
 with pytest.raises(ValueError,match='INVALID_TARGET'):browser_route(s,9,'edit')

@pytest.mark.asyncio
async def test_old_extension_rejected_before_dispatch(tmp_path):
 c=ChromeControl(tmp_path,lambda:state({}))
 with pytest.raises(ValueError,match='ADAPTER_UPDATE_REQUIRED'):await c.inspect_forms(7)
 assert not (tmp_path/'chrome-command.json').exists()

@pytest.mark.asyncio
async def test_permission_disabled_is_not_api_requirement(tmp_path):
 c=ChromeControl(tmp_path,lambda:state({'adapter_version':'0.17.1','interaction':False,'actions':['read']}))
 with pytest.raises(ValueError,match='PERMISSION_REQUIRED'):await c.inspect_forms(7)
 assert not (tmp_path/'chrome-command.json').exists()

def test_dispatch_without_verification_is_not_false_success_or_failure():
 assert evidence_state({'status':'dispatched','verified':False,'content':{'reload_requested':True}})=='dispatched'
 assert evidence_state({'status':'dispatched','error':'Rejected'})=='failed'
 assert evidence_state({'verified':False,'status':'failed'})=='failed'
