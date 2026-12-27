import asyncio,json
import pytest
from agent.core import Engine
from agent.conversation import Conversations

@pytest.mark.asyncio
async def test_context_and_no_execution(tmp_path):
    seen=[]
    async def model(messages,*args):
        seen.append(messages)
        if len(seen)==1:return json.dumps({'reply':'A new note plan is ready for review.','steps':[{'tool':'file.write','target':'note.html','text':'hello'}]})
        return json.dumps({'reply':'Use the on-screen approval button.','steps':[]})
    e=Engine(tmp_path,model_call=model);c=Conversations(e);id=c.start('test')['id']
    a=await c.turn(id,'write note');assert a['task']['status']=='review'
    assert not (tmp_path/'Workspace/note.html').exists()
    b=await c.turn(id,'yes');assert b['task'] is None
    assert seen[1][1]['content']=='write note'
    assert e.get(a['task']['id'])['status']=='review'
    await c.end(id);await e.close()

@pytest.mark.asyncio
async def test_end_cancels_inflight_turn(tmp_path):
    async def model(*args):await asyncio.sleep(100)
    e=Engine(tmp_path,model_call=model);c=Conversations(e);id=c.start('test')['id']
    request=asyncio.create_task(c.turn(id,'hello'));await asyncio.sleep(.01)
    await c.end(id)
    assert request.cancelled() and not e.history()
    with pytest.raises(ValueError):await c.turn(id,'late')
    await e.close()

@pytest.mark.asyncio
async def test_reject_outside_path_and_unknown_tool(tmp_path):
    async def model(*args):return json.dumps({'reply':'bad','steps':[{'tool':'file.write','target':'../secret','text':'x'}]})
    e=Engine(tmp_path,model_call=model);c=Conversations(e);id=c.start('test')['id']
    with pytest.raises(ValueError):await c.turn(id,'write')
    assert not e.history();await c.end(id);await e.close()

@pytest.mark.asyncio
async def test_single_session_and_approved_result_context(tmp_path):
    seen=[]
    async def model(messages,*args):
        seen.append(messages)
        return json.dumps({'reply':'Review this note.' if len(seen)==1 else 'The verified file action completed.','steps':[{'tool':'file.write','target':'note.html','text':'hello'}] if len(seen)==1 else []})
    e=Engine(tmp_path,model_call=model);c=Conversations(e);id=c.start('test')['id']
    with pytest.raises(ValueError):c.start('test')
    task=(await c.turn(id,'write'))['task'];e.start(task['id']);await e.runner
    await c.turn(id,'did it work?');assert 'completed' in seen[-1][0]['content']
    await c.end(id);assert c.start('test')['id']!=id;await e.close()

@pytest.mark.asyncio
async def test_folder_followup_observes_actual_contents(tmp_path):
    seen=[]
    async def model(messages,*args):
        seen.append(messages)
        if len(seen)==1:return json.dumps({'reply':'Review folder','steps':[{'tool':'folder.create','target':'Project'}]})
        return json.dumps({'reply':'Review website','steps':[{'tool':'file.write','target':'Project/website.html','text':'hello'}]})
    e=Engine(tmp_path,model_call=model);c=Conversations(e);id=c.start('test')['id']
    t=(await c.turn(id,'create Project'))['task'];assert t['status']=='completed'
    t=(await c.turn(id,'create website.html in this folder'))['task']
    assert '"current_folder": "Project"' in seen[-1][0]['content']
    assert 'Project' in seen[-1][0]['content']
    e.start(t['id']);await e.runner
    assert (tmp_path/'Workspace/Project/website.html').exists()
    assert not (tmp_path/'Workspace/website.html').exists()
    await c.end(id);await e.close()

@pytest.mark.asyncio
async def test_conflicting_plan_repaired_once(tmp_path):
    calls=[]
    async def model(messages,*args):
        calls.append(messages)
        name='Project' if len(calls)==1 else 'Project-2'
        return json.dumps({'reply':'Review folder','steps':[{'tool':'folder.create','target':name}]})
    e=Engine(tmp_path,model_call=model);(tmp_path/'Workspace/Project').mkdir()
    c=Conversations(e);id=c.start('test')['id'];t=(await c.turn(id,'create a new project folder'))['task']
    assert len(calls)==2 and t['plan']['steps'][0]['target']=='Project-2'
    assert (tmp_path/'Workspace/Project-2').exists()
    await c.end(id);await e.close()

@pytest.mark.asyncio
async def test_repeated_bad_plan_is_rejected(tmp_path):
    async def model(*args):return json.dumps({'reply':'Review','steps':[{'tool':'folder.create','target':'Project'}]})
    e=Engine(tmp_path,model_call=model);(tmp_path/'Workspace/Project').mkdir()
    c=Conversations(e);id=c.start('test')['id']
    with pytest.raises(ValueError,match='Creation conflict'):await c.turn(id,'create Project')
    assert not e.history();await c.end(id);await e.close()

@pytest.mark.asyncio
async def test_voice_approval_bypasses_model_and_survives_question(tmp_path):
    count=0
    async def model(*args):
        nonlocal count
        count+=1
        return json.dumps({'reply':'Review','steps':[{'tool':'file.write','target':'site.html','text':'hello'}] if count==1 else []})
    e=Engine(tmp_path,model_call=model);c=Conversations(e);id=c.start('test')['id']
    await c.turn(id,'create site.html');await c.turn(id,'what is this plan?')
    result=await c.turn(id,'I approve.')
    assert count==2 and result['task']['status']=='completed'
    assert (tmp_path/'Workspace/site.html').read_text()=='hello'
    again=await c.turn(id,'approve');assert count==2 and 'no longer' in again['reply']
    await c.end(id);await e.close()

@pytest.mark.asyncio
async def test_voice_approval_without_pending_does_not_call_model(tmp_path):
    async def model(*args):raise AssertionError('Approval must not reach model')
    e=Engine(tmp_path,model_call=model);c=Conversations(e);id=c.start('test')['id']
    result=await c.turn(id,'approve');assert result['task'] is None
    await c.end(id);await e.close()

@pytest.mark.asyncio
async def test_simple_text_autoexecutes(tmp_path):
    async def model(*args):return json.dumps({'reply':'Review','steps':[{'tool':'folder.create','target':'Auto'},{'tool':'file.write','target':'Auto/a.txt','text':'hello'}]})
    e=Engine(tmp_path,model_call=model);c=Conversations(e);id=c.start('test')['id']
    result=await c.turn(id,'create a folder and note');assert result['task']['status']=='completed'
    assert (tmp_path/'Workspace/Auto/a.txt').read_text()=='hello'
    await c.end(id);await e.close()

@pytest.mark.asyncio
@pytest.mark.parametrize('phrase',['just create it now','go ahead','please create it now','I approve, create it now!'])
async def test_contextual_voice_approval(tmp_path,phrase):
    count=0
    async def model(*args):
        nonlocal count
        count+=1
        return json.dumps({'reply':'Use manual approval','steps':[{'tool':'file.write','target':'site.html','text':'hello'}]})
    e=Engine(tmp_path,model_call=model);c=Conversations(e);id=c.start('test')['id']
    planned=await c.turn(id,'make site.html');assert 'Say approve' in planned['reply']
    result=await c.turn(id,phrase)
    assert count==1 and result['task']['status']=='completed'
    await c.end(id);await e.close()
