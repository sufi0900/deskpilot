import asyncio,json,sqlite3
import pytest
from agent.core import Engine
from agent.contracts import Plan
from agent.tools import Tools
from agent.server import create_app
from fastapi.testclient import TestClient

@pytest.mark.asyncio
async def test_fixture_restart_and_explicit_read_without_write_replay(tmp_path):
    e=Engine(tmp_path);t=e.create_fixture();await e.runner
    before=e.get(t['id']);path=e.tools.path(before['plan']['steps'][0]['target'])
    assert before['status']=='waiting' and before['checkpoint']==1
    assert [r['status'] for r in before['requirements']]==['completed','pending']
    ids=[(r['id'],r['target_id']) for r in before['requirements']]
    stat=path.stat().st_mtime_ns
    await e.close();e=Engine(tmp_path)
    restored=e.active_task()
    assert restored['id']==t['id'] and restored['status']=='waiting'
    assert ids==[(r['id'],r['target_id']) for r in restored['requirements']]
    assert restored['log']==before['log']
    e.resume_fixture(t['id']);await e.runner
    done=e.get(t['id']);assert done['status']=='completed' and done['checkpoint']==2
    assert len(done['log'])==2 and path.stat().st_mtime_ns==stat
    with pytest.raises(ValueError):e.resume_fixture(t['id'])
    await e.close()

@pytest.mark.asyncio
async def test_crash_after_possible_side_effect_never_replays(tmp_path):
    e=Engine(tmp_path)
    t=e.save_plan(Plan(summary='possible side effect',steps=[{'tool':'file.write','target':'note.txt','text':'hello'},{'tool':'file.read','target':'note.txt'}]),'Owner task','test')
    t['status']='running';t['requirements'][0]['status']='running'
    t['log']=[{'tool':'file.write','target':'note.txt','status':'running','step_index':0}];e.store(t)
    e.tools.path('note.txt').write_text('hello')
    e.db.close() # Simulate a process exit without graceful cancellation.
    e=Engine(tmp_path);restored=e.active_task()
    assert restored['status']=='interrupted' and restored['reconciliation']=='required'
    assert restored['requirements'][0]['status']=='uncertain'
    assert restored['requirements'][1]['status']=='pending'
    with pytest.raises(ValueError):e.start(t['id'])
    with pytest.raises(ValueError):e.resume_fixture(t['id'])
    assert e.tools.path('note.txt').read_text()=='hello'
    await e.close()

@pytest.mark.asyncio
async def test_legacy_additive_migration_stable_ids(tmp_path):
    legacy={'id':'a'*24,'created':1,'prompt':'old','model':'test','plan':{'summary':'legacy','steps':[{'tool':'windows.list','target':'','text':''}]},'status':'completed','log':[{'tool':'windows.list','status':'completed','output':{'windows':[]}}],'result':'old result','error':None}
    db=sqlite3.connect(tmp_path/'tasks.sqlite3');db.execute('CREATE TABLE tasks(id TEXT PRIMARY KEY,data TEXT)');db.execute('INSERT INTO tasks VALUES(?,?)',(legacy['id'],json.dumps(legacy)));db.commit();db.close()
    e=Engine(tmp_path);first=e.get(legacy['id']);e.focus(legacy['id']);await e.close()
    e=Engine(tmp_path);second=e.active_task()
    assert first['requirements']==second['requirements']
    assert second['created']==1 and second['result']=='old result' and second['checkpoint']==1
    await e.close()

@pytest.mark.asyncio
async def test_dispatch_does_not_count_as_verified_step(tmp_path):
    class Dispatch(Tools):
        async def run(self,s):return {'status':'dispatched'} if s.tool=='windows.list' else {'text':'read'}
    e=Engine(tmp_path,tools=Dispatch(tmp_path))
    t=e.save_plan(Plan(summary='dispatch',steps=[{'tool':'windows.list'},{'tool':'pc.locations'}]),'','test')
    e.start(t['id']);await e.runner
    done=e.get(t['id']);assert done['checkpoint']==0 and done['reconciliation']=='required'
    await e.close()

def test_fixture_api_persists_active_task_and_provider_context(tmp_path):
    app=create_app(tmp_path,token='test')
    headers={'x-agent-token':'test'}
    with TestClient(app) as c:
        response=c.post('/demo/persistence',headers=headers);assert response.status_code==200
        tid=response.json()['id']
        for _ in range(40):
            task=c.get('/task-state',headers=headers).json()['task']
            if task['status']=='waiting':break
            import time;time.sleep(.01)
        assert task['checkpoint']==1 and task['id']==tid
        awareness=c.get('/awareness',headers=headers).json()
        assert awareness['task_state']['active_task']['id']==tid
        assert c.post('/tasks/'+'f'*24+'/focus',headers=headers).status_code==400
    with TestClient(create_app(tmp_path,token='test')) as c:
        restored=c.get('/task-state',headers=headers).json()['task']
        assert restored['id']==tid and restored['requirements'][1]['status']=='pending'
