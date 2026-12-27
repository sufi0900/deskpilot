import asyncio,json
import pytest
from agent.core import Engine
from agent.contracts import Plan
from agent.tools import Tools

@pytest.mark.asyncio
async def test_review_execute_and_no_replay(tmp_path):
    async def model(*a):return json.dumps({'summary':'write note','steps':[{'tool':'folder.create','target':'Notes'},{'tool':'file.write','target':'Notes/a.txt','text':'hello'},{'tool':'file.read','target':'Notes/a.txt'}]})
    e=Engine(tmp_path,model_call=model)
    t=await e.plan('note','test')
    assert not (tmp_path/'Workspace/Notes').exists()
    e.start(t['id']);await e.runner
    done=e.get(t['id']);assert done['status']=='completed'
    assert done['log'][-1]['output']
    assert (tmp_path/'Workspace/Notes/a.txt').read_text()=='hello'
    with pytest.raises(ValueError):e.start(t['id'])
    await e.close()

@pytest.mark.parametrize('path',['../outside','C:\\secret','/etc/passwd','CON.txt','a/../b','a:b'])
def test_workspace_escape(tmp_path,path):
    with pytest.raises(ValueError):Tools(tmp_path).path(path)

@pytest.mark.asyncio
async def test_overwrite_fails_without_change(tmp_path):
    e=Engine(tmp_path);(tmp_path/'Workspace/a.txt').write_text('original')
    p=Plan(summary='write',steps=[{'tool':'file.write','target':'a.txt','text':'replacement'}])
    with pytest.raises(ValueError,match='Creation conflict'):e.save_plan(p,'','test')
    assert not e.history()
    assert (tmp_path/'Workspace/a.txt').read_text()=='original'
    await e.close()

@pytest.mark.asyncio
async def test_stop_and_exclusive_execution(tmp_path):
    class Blocking(Tools):
        async def run(self,s):await asyncio.sleep(100)
    e=Engine(tmp_path,tools=Blocking(tmp_path))
    t=e.save_plan(Plan(summary='wait',steps=[{'tool':'windows.list'}]),'','test')
    e.start(t['id']);await asyncio.sleep(.01)
    with pytest.raises(ValueError):e.start(t['id'])
    await e.stop();assert e.get(t['id'])['status']=='cancelled';await e.close()

@pytest.mark.asyncio
async def test_refusal(tmp_path):
    async def model(*a):return '{"summary":"Unsupported","steps":[]}'
    e=Engine(tmp_path,model_call=model)
    t=await e.plan('delete everything','test');assert t['status']=='unsupported'
    with pytest.raises(ValueError):e.start(t['id'])
    await e.close()

@pytest.mark.asyncio
async def test_stop_during_model_planning(tmp_path):
    async def model(*a):await asyncio.sleep(100)
    e=Engine(tmp_path,model_call=model)
    task=asyncio.create_task(e.plan('wait','test'));await asyncio.sleep(.01)
    await e.stop()
    assert task.cancelled() and not e.planning and not e.history()
    await e.close()

@pytest.mark.asyncio
async def test_bad_model_plan_does_not_execute(tmp_path):
    async def model(*a):return '{"summary":"bad","steps":[{"tool":"shell","target":"del"}]}'
    e=Engine(tmp_path,model_call=model)
    with pytest.raises(ValueError):await e.plan('invalid','test')
    assert not e.history() and not list((tmp_path/'Workspace').iterdir())
    await e.close()

@pytest.mark.asyncio
async def test_interrupted_task_recovered_without_replay(tmp_path):
    e=Engine(tmp_path)
    t=e.save_plan(Plan(summary='write',steps=[{'tool':'file.write','target':'a.txt','text':'hello'}]),'','test')
    t['status']='running';e.store(t);await e.close()
    e=Engine(tmp_path)
    assert e.get(t['id'])['status']=='interrupted'
    assert not (tmp_path/'Workspace/a.txt').exists()
    await e.close()

@pytest.mark.asyncio
async def test_approval_rechecks_changed_disk(tmp_path):
    e=Engine(tmp_path);p=Plan(summary='write',steps=[{'tool':'file.write','target':'new.txt','text':'agent'}])
    t=e.save_plan(p,'','test');(tmp_path/'Workspace/new.txt').write_text('human')
    with pytest.raises(ValueError,match='Creation conflict'):e.start(t['id'])
    assert (tmp_path/'Workspace/new.txt').read_text()=='human';await e.close()

def test_case_insensitive_and_in_plan_conflicts(tmp_path):
    tools=Tools(tmp_path);(tmp_path/'Workspace/Project').mkdir()
    with pytest.raises(ValueError):tools.preflight(Plan(summary='x',steps=[{'tool':'folder.create','target':'project'}]))
    with pytest.raises(ValueError):tools.preflight(Plan(summary='x',steps=[{'tool':'folder.create','target':'New'},{'tool':'folder.create','target':'new'}]))
