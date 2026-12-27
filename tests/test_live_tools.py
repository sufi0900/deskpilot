import pytest
from agent.core import Engine
from agent.live_tools import LiveTools

@pytest.mark.asyncio
async def test_live_creation_context_and_no_replay(tmp_path):
    e=Engine(tmp_path);live=LiveTools(e);id=live.start()['id']
    args={'summary':'note','steps':[{'tool':'folder.create','target':'Live'},{'tool':'file.write','target':'Live/a.txt','text':'hello'}]}
    result=await live.tool(id,'call1','propose_plan',args)
    assert result['task']['status']=='completed'
    assert result['observations']['current_folder']=='Live'
    assert (tmp_path/'Workspace/Live/a.txt').read_text()=='hello'
    assert await live.tool(id,'call1','propose_plan',args)==result
    with pytest.raises(ValueError):await live.tool(id,'call2','propose_plan',args)
    await live.end(id);await e.close()

@pytest.mark.asyncio
async def test_live_approval_needs_actual_input(tmp_path):
    class Tools:
        pass
    e=Engine(tmp_path);live=LiveTools(e);id=live.start()['id']
    result=await live.tool(id,'p','propose_plan',{'summary':'read public','steps':[{'tool':'browser.read'}]})
    assert result['task']['status']=='review'
    with pytest.raises(ValueError,match='context changed'):await live.tool(id,'approve1','approve_plan',{})
    live.input(id,'I approve')
    # No browser open: execution failure must be returned, not claimed success.
    ctx=live.approval_context(id)
    result=await live.tool(id,'approve2','approve_plan',{'task_id':ctx['task_id'],'revision':ctx['revision'],'intent':'approve'})
    assert result['task']['status']=='failed'
    assert 'Open a public website first' in result['task']['error']
    with pytest.raises(ValueError):await live.tool(id,'approve3','approve_plan',{})
    await live.end(id);await e.close()

@pytest.mark.asyncio
async def test_live_end_discards_review_and_rejects_old_session(tmp_path):
    e=Engine(tmp_path);live=LiveTools(e);id=live.start()['id']
    result=await live.tool(id,'p','propose_plan',{'summary':'list page','steps':[{'tool':'browser.read'}]})
    await live.end(id)
    assert e.get(result['task']['id'])['status']=='cancelled'
    with pytest.raises(ValueError):live.input(id,'approve')
    await e.close()

@pytest.mark.asyncio
async def test_live_rejects_escape_before_execution(tmp_path):
    e=Engine(tmp_path);live=LiveTools(e);id=live.start()['id']
    with pytest.raises(ValueError):await live.tool(id,'p','propose_plan',{'summary':'bad','steps':[{'tool':'file.write','target':'../x.txt','text':'x'}]})
    assert not e.history();await live.end(id);await e.close()

@pytest.mark.asyncio
async def test_visible_chatgpt_launch_does_not_read_page(tmp_path,monkeypatch):
    from agent.contracts import Step
    from agent import tools
    import webbrowser
    seen=[]
    async def public(url,allow_chatgpt=False):assert allow_chatgpt;return url
    monkeypatch.setattr(tools,'public_url',public)
    monkeypatch.setattr(webbrowser,'open',lambda url,new:seen.append((url,new)) or True)
    e=Engine(tmp_path)
    result=await e.tools.run(Step(tool='browser.open_visible',target='https://chatgpt.com'))
    assert result['launched'] and seen==[('https://chatgpt.com',2)]
    assert e.tools.page is None
    await e.close()

@pytest.mark.asyncio
async def test_provider_cancellation_discards_review(tmp_path):
    e=Engine(tmp_path);live=LiveTools(e);id=live.start()['id']
    result=await live.tool(id,'p','propose_plan',{'summary':'read','steps':[{'tool':'browser.read'}]})
    await live.cancel(id)
    assert e.get(result['task']['id'])['status']=='cancelled'
    live.input(id,'I approve')
    with pytest.raises(ValueError):await live.tool(id,'a','approve_plan',{})
    await live.end(id);await e.close()
