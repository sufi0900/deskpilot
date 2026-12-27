import asyncio
import json
from pathlib import Path
from types import SimpleNamespace as NS
import pytest
from agent.execution_contract import execution_outcome
from agent.controlled_forms import ControlledForms
from agent.desktop_workflow import fill_window
from agent.core import Engine
from agent.contracts import Plan

@pytest.mark.parametrize('adapter',['forms','desktop'])
@pytest.mark.parametrize('result,expected',[
    ({'status':'completed','verified':True},True),
    ({'status':'completed'},False),
    ({'status':'partial','verified':True},True),
    ({'status':'completed','verified':False},False),
    ({'status':'dispatched'},False),
    ({'status':'completed','verified':True,'reconciliation':'required'},False),
])
@pytest.mark.asyncio
async def test_shared_boundary_on_real_workflow_wrappers(adapter,result,expected):
    events=[]
    async def inspect(*a):
        events.append('discover')
        return {'content':{'frames':[{'frame_id':0,'chrome_document_id':'doc','forms':[{'id':'f','title':'A'}]}]}}
    async def read(*a):
        events.append('read')
        return {'form_snapshot':'fresh','content':{'form':{'fields':[{'id':'s','label':'Subject','semantic':'subject'}]}}}
    async def write(*a,**kw):events.append('act_verify');return result
    if adapter=='forms':
        engine=NS(tools=NS(chrome=NS(inspect_forms=inspect,read_form=read)),diagnostics=NS(add=lambda *a,**kw:None))
        workflow=ControlledForms(engine,NS(run=write))
        args={'tab_id':1,'form':'A','fields':[{'field':'subject','text':''}]}
        outcome=await workflow.run({'turn':1,'input':'Clear subject'},args)
        assert (await workflow.run({'turn':1,'input':'Clear subject'},args))['status']=='blocked'
        assert events==['discover','read','act_verify']
    else:
        def windows():events.append('discover');return None,[{'title':'Notepad','handle':1,'pid':2}]
        async def activate(*a):events.append('activate')
        async def desktop(tool,*a):
            if tool=='desktop.observe':
                events.append('read');return {'controls':[{'can_fill':True,'name':'Editor','ref':'fresh'}]}
            assert a[0]=='fresh';return await write()
        tools=NS(input_lock=asyncio.Lock(),windows=windows,window_action=activate,desktop=NS(run=desktop))
        outcome=await fill_window(tools,'Notepad','','')
        assert events==['discover','activate','read','act_verify']
    assert outcome['requested_satisfied'] is expected
    assert outcome['interaction_state']==('completed' if expected else 'uncertain')
    assert outcome['ready_for_next_stage'] is None
    assert outcome['evidence']['verified'] is (result.get('verified') is True)

def test_clear_success_is_independent_of_readiness():
    result=execution_outcome({'verified':True,'status':'partial'},ready=False)
    assert result['requested_satisfied'] and result['status']=='completed'
    assert result['ready_for_next_stage'] is False

@pytest.mark.asyncio
async def test_goal_survives_internal_read_start_and_restart(tmp_path):
    engine=Engine(tmp_path)
    goal=engine.save_plan(Plan(summary='Owner goal',steps=[]),'Clear recipient and set subject','test')
    # Explicit parent identity separates internal reads from owner goals.
    child=engine.save_plan(Plan(summary='Read current state',steps=[{'tool':'windows.list'}]),'Internal check','test',parent_goal_id=goal['id'])
    engine.focus(child['id'])
    assert engine.active_task()['id']==goal['id']
    assert engine.task_context()['subtasks'][0]['id']==child['id']
    engine.tools.windows=lambda:(None,[])
    engine.start(child['id']);await engine.runner
    assert engine.active_task()['id']==goal['id']
    await engine.close()
    restored=Engine(tmp_path)
    assert restored.active_task()['id']==goal['id']
    assert restored.get(child['id'])['parent_goal_id']==goal['id']
    await restored.close()

def test_nine_orders_share_one_source():
    from agent.tool_policy import POLICY
    root=Path(__file__).resolve().parents[1]
    orders=json.loads((root/'standing-orders.json').read_text())
    assert len(orders['rules'])==9
    assert all(rule in POLICY for rule in orders['rules'])
