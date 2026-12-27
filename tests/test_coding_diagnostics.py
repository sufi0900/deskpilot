import json,pytest
from agent.core import Engine
from agent.coding import prepare_code,validate_html
from fastapi.testclient import TestClient
from agent.server import create_app

HTML='<html><head><title>Example</title></head><body><section>About</section><section>Projects</section><section>Contact</section></body></html>'
@pytest.mark.asyncio
async def test_code_repairs_invalid_draft_without_execution(tmp_path):
    calls=[]
    async def model(messages,*_):
        calls.append(messages.copy());return json.dumps({'title':'Sample','html':HTML if len(calls)>1 else HTML.replace('</body>','<script>new THREE.Scene()</script></body>')})
    e=Engine(tmp_path,model_call=model)
    try:
        t=await prepare_code(e,'Build a portfolio','test')
        assert len(calls)==2 and t['status']=='review'
        assert len(t['code_checks'])==4
        assert not list(e.tools.workspace.iterdir())
    finally:await e.close()

def test_export_excludes_conversation_and_validates_metrics(tmp_path):
    with TestClient(create_app(tmp_path,token='s')) as c:
        h={'X-Agent-Token':'s'}
        assert c.get('/diagnostics').status_code==401
        assert c.post('/metrics',headers=h,json={'transcription':1,'thinking':2,'prompt':'secret'}).status_code==422
        assert c.post('/metrics',headers=h,json={'transcription':1,'thinking':2}).status_code==200
        result=c.get('/diagnostics',headers=h).json()
        assert result['events'][0]['thinking']==2
        assert 'prompt' not in result['events'][0]

def test_cube_and_missing_library_rejected():
    with pytest.raises(ValueError):validate_html('<html><head><title>Cube</title></head><body><script>new THREE.Scene()</script></body></html>')
