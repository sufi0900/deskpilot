from fastapi.testclient import TestClient
from agent.server import create_app

def test_api_rejects_untrusted_requests_and_demo_needs_approval(tmp_path):
    app=create_app(tmp_path,token='test-secret')
    with TestClient(app) as c:
        assert c.get('/health').status_code==401
        h={'X-Agent-Token':'test-secret'}
        assert c.get('/health',headers=h).status_code==200
        assert c.get('/health',headers={**h,'Origin':'https://evil.example'}).status_code==403
        assert c.get('/health',headers={**h,'Host':'evil.example'}).status_code==403
        t=c.post('/demo/folder',headers=h).json()
        assert t['status']=='review'
        assert not list((tmp_path/'Workspace').iterdir())


def test_approved_demo_executes_end_to_end(tmp_path):
    import time
    with TestClient(create_app(tmp_path,token='secret')) as c:
        h={'X-Agent-Token':'secret'}
        t=c.post('/demo/folder',headers=h).json()
        assert c.post('/tasks/'+t['id']+'/approve',headers=h).status_code==200
        for _ in range(100):
            result=c.get('/tasks/'+t['id'],headers=h).json()
            if result['status']!='running':break
            time.sleep(.01)
        assert result['status']=='completed'
        assert result['log'][2]['output']['text']=='Hello from PC Voice Agent.'
        assert c.post('/tasks/'+t['id']+'/approve',headers=h).status_code==400
        assert len(c.get('/tasks',headers=h).json())==1

def test_speech_language_settings_are_validated_and_persisted(tmp_path):
    h={'X-Agent-Token':'secret'}
    with TestClient(create_app(tmp_path,token='secret')) as c:
        assert c.get('/speech-settings',headers=h).json()['language']=='auto'
        assert c.post('/speech-settings',headers=h,json={'language':'ur'}).json()['language']=='ur'
        assert c.post('/speech-settings',headers=h,json={'language':'invalid'}).status_code==422
    with TestClient(create_app(tmp_path,token='secret')) as c:
        assert c.get('/speech-settings',headers=h).json()['language']=='ur'

def test_gemini_routes_auth_and_session_exclusion(tmp_path):
    h={'X-Agent-Token':'secret'}
    with TestClient(create_app(tmp_path,token='secret')) as c:
        assert c.post('/live/start').status_code==401
        live=c.post('/live/start',headers=h).json()
        assert c.post('/conversations',headers=h,json={'text':'start','model':'test'}).status_code==400
        c.post('/live/'+live['id']+'/input',headers=h,json={'text':'Create API-Live folder'})
        blocked=c.post('/live/'+live['id']+'/tool',headers=h,json={'call_id':'before-decision','name':'workspace_state','args':{}}).json()
        assert blocked['errorCode']=='TURN_INTENT_REQUIRED'
        decision=c.post('/live/'+live['id']+'/tool',headers=h,json={'call_id':'decision','name':'classify_owner_turn','args':{'kind':'action','source_excerpt':'Create API-Live folder'}}).json()
        assert decision['kind']=='action'
        c.post('/live/'+live['id']+'/tool',headers=h,json={'call_id':'intent','name':'record_task_intent','args':{'transition':'new','goal':'Create API-Live folder','operations':[{'target':'API-Live','operation':'create'}]}})
        tool=c.post('/live/'+live['id']+'/tool',headers=h,json={'call_id':'1','name':'propose_plan','args':{'summary':'create','steps':[{'tool':'folder.create','target':'API-Live'}]}}).json()
        assert tool['task']['status']=='completed'
        assert c.post('/live/'+live['id']+'/end',headers=h).status_code==200
        assert c.post('/live/'+live['id']+'/input',headers=h,json={'text':'approve'}).status_code==400
