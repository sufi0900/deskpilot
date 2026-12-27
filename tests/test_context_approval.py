import pytest
from agent.core import Engine
from agent.live_tools import LiveTools

@pytest.mark.asyncio
async def test_approval_is_bound_to_new_turn_and_exact_pending_plan(tmp_path):
    e=Engine(tmp_path);live=LiveTools(e);id=live.start()['id'];live.input(id,'Click send',1)
    p=await live.tool(id,'p','propose_plan',{'summary':'Send Hi','steps':[{'tool':'assistant.click','target':'x'}]})
    live.input(id,'Click send please',1)
    assert not live.approval_context(id)['eligible']
    live.input(id,'Please carry on with that',2);ctx=live.approval_context(id);assert ctx['eligible']
    for args in [{'task_id':'wrong','revision':ctx['revision'],'intent':'approve'},{'task_id':ctx['task_id'],'revision':ctx['revision']-1,'intent':'approve'}]:
        with pytest.raises(ValueError):await live.tool(id,'bad','approve_plan',args)
    with pytest.raises(ValueError,match='clearly authorize'):await live.tool(id,'unclear','approve_plan',{'task_id':ctx['task_id'],'revision':ctx['revision'],'intent':'unclear'})
    assert e.get(p['task']['id'])['status']=='review'
    r=await live.tool(id,'reject','approve_plan',{'task_id':ctx['task_id'],'revision':ctx['revision'],'intent':'reject'});assert r['task']['status']=='cancelled'
    await live.end(id);await e.close()

@pytest.mark.asyncio
async def test_approval_cannot_replay_after_replacement(tmp_path):
    e=Engine(tmp_path);live=LiveTools(e);id=live.start()['id']
    await live.tool(id,'p','propose_plan',{'summary':'A','steps':[{'tool':'assistant.click','target':'x'}]})
    live.input(id,'Sure, proceed');ctx=live.approval_context(id)
    await live.tool(id,'p2','propose_plan',{'summary':'B','steps':[{'tool':'assistant.click','target':'y'}]})
    with pytest.raises(ValueError):await live.tool(id,'a','approve_plan',{'task_id':ctx['task_id'],'revision':ctx['revision'],'intent':'approve'})
    await live.end(id);await e.close()
