import json
import pytest
from agent.core import Engine
from agent.live_tools import LiveTools
from agent.knowledge import Knowledge
from agent.execution_contract import execution_outcome,adapter_outcome

@pytest.mark.asyncio
async def test_public_intent_gate_no_write_and_internal_retry(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);sid=live.start(direct=True,structured=True)['id'];live.input(sid,'Create a folder Notes')
 plan={'summary':'Create Notes','steps':[{'tool':'folder.create','target':'Notes'}]}
 r=await live.tool(sid,'blocked','propose_plan',plan);assert r['errorCode']=='INTENT_REQUIRED';assert not (tmp_path/'Workspace'/'Notes').exists()
 await live.tool(sid,'intent','record_task_intent',{'transition':'new','goal':'Create Notes','operations':[{'target':'Notes','operation':'create'}]})
 r=await live.tool(sid,'write','propose_plan',plan);assert r['task']['status']=='completed';assert (tmp_path/'Workspace'/'Notes').exists()
 assert live.observations()['task_knowledge'] is not None
 live.input(sid,'Stop this task');await live.tool(sid,'cancel','record_task_intent',{'transition':'cancel'})
 assert (await live.tool(sid,'blocked-again','propose_plan',plan))['errorCode']=='INTENT_REQUIRED'
 await live.end(sid);await e.close()

@pytest.mark.asyncio
async def test_knowledge_limits_provenance_and_eval_exclusion(tmp_path):
 e=Engine(tmp_path);k=Knowledge(e.db);r=k.search('clear recipient subject preserve body',limit=100)
 assert 0<len(r['records'])<=6 and all(x['source_url'] and x['validation_state'] for x in r['records'])
 assert any(x['id']=='procedure-edit' for x in r['records'])
 assert all(not x['id'].startswith('holdout-') for x in r['records'])
 assert sum(len(x['text']) for x in r['records'])<=5500
 assert not k.search('unrecognizable-xyzabcdef')['records']
 assert len(k.skills())==10
 await e.close()

@pytest.mark.asyncio
async def test_goal_completion_requires_exact_verified_postconditions(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);f=live.foundation;f.capture('s',1,'Clear subject')
 goal=f.record('s',1,{'transition':'new','goal':'Clear subject','target_context':'Draft B','operations':[{'target':'subject','operation':'clear'}]})['goal']
 result={'requested_satisfied':True,'content':{'form':{'fields':[{'semantic':'subject','value':''}]}}}
 f.verify_fields(result,[{'field':'subject'}],'Draft A');assert f.current()['status']=='pending'
 f.verify_fields({**result,'requested_satisfied':False},[{'field':'subject'}],'Draft B');assert f.current()['status']=='pending'
 f.verify_fields(result,[{'field':'subject'}],'Draft B');assert f.current()['status']=='completed'
 await e.close()

@pytest.mark.parametrize('tool',['file.write','desktop.fill','chrome.act'])
def test_no_false_completion_for_adapter_families(tool):
 assert not adapter_outcome(tool,{'status':'completed'})['requested_satisfied']
 assert adapter_outcome(tool,{'verified':True})['requested_satisfied']
 assert not adapter_outcome(tool,{'verified':True,'reconciliation':'required'})['requested_satisfied']
 assert not adapter_outcome(tool,{'status':'blocked'})['requested_satisfied']

@pytest.mark.asyncio
async def test_pending_dispatch_does_not_execute_dependent_write(tmp_path):
 e=Engine(tmp_path)
 from agent.contracts import Plan
 async def run(step):return {'dispatched':True}
 e.tools.run=run
 task=e.save_plan(Plan(summary='dispatch then write',steps=[{'tool':'app.open','target':'notepad'},{'tool':'folder.create','target':'ShouldNotExist'}]),'test','test')
 e.start(task['id']);await e.runner
 assert e.get(task['id'])['status']=='dispatched' and len(e.get(task['id'])['log'])==1
 assert not (tmp_path/'Workspace'/'ShouldNotExist').exists();await e.close()

@pytest.mark.asyncio
async def test_foundation_export_clear_and_sandbox_isolation(tmp_path):
 e=Engine(tmp_path);f=LiveTools(e).foundation;run=f.practice('new')
 assert f.operate_practice(run['id'],[{'target':'subject','operation':'replace','value':'Proposal'}])['verified']
 assert f.practice('read',run['id'])['fields']['body']=='Preserve this body'
 assert f.current() is None
 assert f.export()['practice'];f.clear();assert not f.export()['practice'];await e.close()

@pytest.mark.asyncio
async def test_owner_reference_scope_persistence_and_removal(tmp_path):
 e=Engine(tmp_path);k=Knowledge(e.db)
 saved=k.add_reference('Zephyr account mapping','Work means second account','agency')
 assert not k.search('Zephyr',scope='general')['records']
 assert k.search('Zephyr',scope='agency')['records'][0]['trust']=='untrusted_reference'
 assert Knowledge(e.db).search('Zephyr',scope='agency')['records']
 k.remove_reference(saved['id']);assert not k.search('Zephyr',scope='agency')['records']
 with pytest.raises(ValueError):k.remove_reference('procedure-edit')
 with pytest.raises(ValueError):k.search('test',limit={})
 await e.close()

@pytest.mark.asyncio
async def test_dependency_invalidation_and_malformed_sandbox(tmp_path):
 e=Engine(tmp_path);k=Knowledge(e.db)
 from agent import knowledge
 original=knowledge.DEPENDENCIES['execution_contract'];knowledge.DEPENDENCIES['execution_contract']=999
 try:
  assert all(s['validation_state']=='needs_revalidation' for s in k.skills())
  assert not k.search('clear recipient')['records']
 finally:knowledge.DEPENDENCIES['execution_contract']=original
 f=LiveTools(e).foundation;r=f.practice('new')
 for changes in [None,[],[{}],[{'target':'subject','operation':'replace','value':{}}]]:
  with pytest.raises(ValueError):f.operate_practice(r['id'],changes)
 assert f.practice('read',r['id'])['fields']['subject']=='Old subject'
 await e.close()
