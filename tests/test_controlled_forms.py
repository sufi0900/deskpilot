import types
import pytest
from agent.controlled_forms import ControlledForms
from agent.core import Engine
from agent.live_tools import LiveTools

ARGS={'tab_id':7,'form':'Draft A','fields':[{'field':'body','text':'Better'}]}
SESSION={'turn':1,'input':'Improve the body'}
def fixture(reader,writer):
 e=types.SimpleNamespace(tools=types.SimpleNamespace(chrome=types.SimpleNamespace(read_form=reader)),diagnostics=types.SimpleNamespace(add=lambda *a,**k:None))
 c=ControlledForms(e,types.SimpleNamespace(run=writer))
 async def inspect(*a):return {'content':{'frames':[{'frame_id':0,'chrome_document_id':'doc','forms':[{'id':'form','title':'Draft A'}]}]}}
 e.tools.chrome.inspect_forms=inspect
 return c
@pytest.mark.asyncio
async def test_executor_owns_read_write_sequence_and_blocks_replay():
 events=[]
 async def read(*a):events.append('read');return {'form_snapshot':'fresh','content':{'form':{'fields':[{'id':'body-id','label':'Body','semantic':'body'}]}}}
 async def write(*a,**k):events.append('write');assert a[1]=='fresh';assert k['changes'][0]['field_id']=='body-id';return {'status':'completed','verified':True}
 c=fixture(read,write);assert (await c.run(SESSION,ARGS))['status']=='completed'
 assert (await c.run(SESSION,ARGS))['status']=='blocked';assert events==['read','write']
 with pytest.raises(ValueError,match='WAITING'):c.resume(SESSION,ARGS)
 c.resume({**SESSION,'turn':2},ARGS);await c.run({**SESSION,'turn':2},ARGS);assert events==['read','write','read','write']
@pytest.mark.asyncio
async def test_loading_read_retried_once_then_stops_across_call_ids():
 calls=[]
 async def read(*a):calls.append(1);raise ValueError('PAGE_LOADING: Wait')
 async def write(*a,**k):assert False
 c=fixture(read,write);r=await c.run(SESSION,ARGS);assert r['read_attempts']==2 and r['status']=='blocked'
 await c.run(SESSION,ARGS);assert len(calls)==2
@pytest.mark.asyncio
async def test_owner_conflict_does_not_retry_write():
 async def read(*a):return {'form_snapshot':'fresh','content':{'form':{'fields':[{'id':'body-id','label':'Body','semantic':'body'}]}}}
 writes=[]
 async def write(*a,**k):writes.append(1);raise ValueError('FORM_CONFLICT: Owner changed body')
 c=fixture(read,write);r=await c.run(SESSION,ARGS);assert r['interaction_state']=='blocked' and len(writes)==1
@pytest.mark.asyncio
async def test_uncertain_write_requires_reconciliation_not_replay():
 async def read(*a):return {'form_snapshot':'fresh','content':{'form':{'fields':[{'id':'body-id','label':'Body','semantic':'body'}]}}}
 async def write(*a,**k):raise ValueError('PAGE_UNAVAILABLE: Navigated after write')
 c=fixture(read,write);r=await c.run(SESSION,ARGS);assert r['interaction_state']=='uncertain'
 with pytest.raises(ValueError,match='RECONCILIATION'):c.resume({**SESSION,'turn':2},ARGS)
 r=await c.reconcile({**SESSION,'turn':2},ARGS);assert r['interaction_state']=='waiting_for_owner'
@pytest.mark.asyncio
async def test_question_blocks_actions_until_new_owner_turn(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);id=live.start()['id'];live.input(id,'I need help')
 r=await live.tool(id,'q','ask_owner_question',{'question':'Which folder?'})
 assert r['status']=='waiting'
 r=await live.tool(id,'next','workspace_state',{});assert r['status']=='waiting'
 live.input(id,'Downloads');r=await live.tool(id,'after','workspace_state',{});assert r.get('status')!='waiting'
 await e.close()

@pytest.mark.asyncio
async def test_new_owner_turn_restarts_safe_block_without_resume_tool():
 calls=[]
 async def read(*a):
  calls.append('read')
  if len(calls)==1:raise ValueError('INVALID_TARGET: Not visible')
  return {'form_snapshot':'fresh','content':{'form':{'fields':[{'id':'body-id','label':'Body','semantic':'body'}]}}}
 async def write(*a,**k):return {'status':'completed','verified':True}
 c=fixture(read,write)
 assert (await c.run(SESSION,ARGS))['interaction_state']=='blocked'
 assert (await c.run(SESSION,ARGS))['errorCode']=='TASK_STOPPED'
 assert (await c.run({**SESSION,'turn':2},ARGS))['status']=='completed'

@pytest.mark.asyncio
async def test_missing_form_distinct_from_ambiguous():
 async def unused(*a,**k):assert False
 c=fixture(unused,unused)
 with pytest.raises(ValueError,match='FORM_TARGET_NOT_FOUND'):
  await c.resolve({**ARGS,'form':'Missing draft'})
