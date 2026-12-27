import json,struct,zlib
import pytest
from agent.artifacts import Artifacts
from agent.core import Engine
from agent.live_tools import LiveTools
from agent.server import create_app
from fastapi.testclient import TestClient

def png():
    def chunk(name,data):return struct.pack('>I',len(data))+name+data+struct.pack('>I',zlib.crc32(name+data)&0xffffffff)
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',1,1,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b'\0\xff\0\0'))+chunk(b'IEND',b'')

@pytest.mark.asyncio
async def test_capture_save_restart_open_exact_id_and_detect_changed_bytes(tmp_path):
    launches=[]
    artifacts=Artifacts(tmp_path,capture=lambda bounds:png(),launch=lambda p,reveal:launches.append((p,reveal)))
    result=await artifacts.capture();record=result['artifact'];path=tmp_path/'Artifacts'/('capture-'+record['artifact_id']+'.png')
    assert path.read_bytes()==png() and record['width']==record['height']==1
    assert record['path']==str(path) and record['captured_at'] and record['sha256']
    restarted=Artifacts(tmp_path,launch=lambda p,reveal:launches.append((p,reveal)))
    opened=await restarted.open(record['artifact_id'])
    assert opened['status']=='dispatched' and launches==[(path,False)]
    other=await artifacts.capture();path.write_bytes(b'broken')
    with pytest.raises(ValueError,match='ARTIFACT_INVALID'):await restarted.open(record['artifact_id'])
    assert len(launches)==1
    path.unlink()
    with pytest.raises(ValueError,match='ARTIFACT_NOT_FOUND'):restarted.inspect(record['artifact_id'])
    assert restarted.inspect(other['artifact']['artifact_id'])['verified']

@pytest.mark.asyncio
async def test_invalid_capture_never_registers_or_reports_success(tmp_path):
    artifacts=Artifacts(tmp_path,capture=lambda bounds:b'not an image')
    with pytest.raises(ValueError,match='ARTIFACT_INVALID'):await artifacts.capture()
    assert not list((tmp_path/'Artifacts').iterdir())

@pytest.mark.asyncio
async def test_live_capture_replay_deduplicates_and_schema_rejects_before_action(tmp_path):
    engine=Engine(tmp_path);engine.tools.artifacts.capture_impl=lambda bounds:png()
    live=LiveTools(engine);id=live.start(direct=True)['id']
    with pytest.raises(ValueError,match='UNKNOWN_TOOL'):await live.tool(id,'bad','capture_magic',{})
    with pytest.raises(ValueError,match='INVALID_ARGUMENTS'):await live.tool(id,'bad','capture_screenshot',{'unexpected':'secret'})
    captured=await live.tool(id,'once','capture_screenshot',{})
    assert await live.tool(id,'once','capture_screenshot',{})==captured
    with pytest.raises(ValueError,match='call ID'):await live.tool(id,'once','inspect_artifact',{'artifact_id':captured['artifact']['artifact_id']})
    assert len(list((tmp_path/'Artifacts').iterdir()))==1
    await live.end(id);await engine.close()

@pytest.mark.asyncio
async def test_failed_verification_inside_successful_adapter_return_fails_task(tmp_path):
    engine=Engine(tmp_path)
    async def failed(step):return {'verified':False,'status':'failed','reason':'mock adapter failure'}
    engine.tools.run=failed
    from agent.contracts import Plan,Step
    task=engine.save_plan(Plan(summary='check',steps=[Step(tool='windows.list')]),'check','fixture')
    engine.start(task['id']);await engine.runner;task=engine.get(task['id'])
    assert task['status']=='failed' and task['error_code']=='VERIFICATION_FAILED'
    assert task['log'][0]['output']['verified'] is False and task['log'][0]['action_id']
    await engine.close()

def test_api_validation_is_structured_and_redacted(tmp_path):
    with TestClient(create_app(tmp_path,token='test')) as c:
        h={'X-Agent-Token':'test'}
        response=c.post('/live/start',json={},headers=h);id=response.json()['id']
        response=c.post('/live/'+id+'/tool',headers=h,json={'call_id':'x','name':'not_a_tool','args':{}})
        assert response.status_code==400 and response.json()['error_code']=='UNKNOWN_TOOL'
        response=c.post('/live/'+id+'/input',headers=h,json={'text':123,'secret':'do-not-log-this'})
        assert response.status_code==422 and response.json()['error_code']=='INVALID_ARGUMENTS'
        assert 'do-not-log-this' not in response.text and response.headers['X-Request-ID']
