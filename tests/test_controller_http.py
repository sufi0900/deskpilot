"""Actual FastAPI HTTP boundary; browser IO is replaced, not the route handlers."""
import tempfile,sys,unittest
from pathlib import Path
from fastapi.testclient import TestClient
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.server import create_app
class HttpBoundary(unittest.TestCase):
 def test_routes_and_closed_browser_diagnostics(self):
  with tempfile.TemporaryDirectory() as d:
   app=create_app(root=d,token='test')
   with TestClient(app,headers={'X-Agent-Token':'test'}) as c:
    r=c.get('/browser/reliability');self.assertEqual(r.status_code,200,r.text);self.assertFalse(r.json()['playwright']['running']);self.assertTrue(r.json()['playwright']['browser_session_id'])
    start=c.post('/controller/start',json={'chat_id':'a','goal':'Read example','request_id':'one','provider':'ollama','model':'test'})
    self.assertEqual(start.status_code,200,start.text);tid=start.json()['id']
    phase=c.post('/controller/phase',json={'chat_id':'a','id':tid,'stage':'planning'});self.assertEqual(phase.status_code,200,phase.text)
    progress=c.get('/agent/unified-progress?chat_id=a').json();self.assertEqual(progress['current_highlight'],'Choosing the next browser action');self.assertIsInstance(progress['steps'][-1]['at_seconds'],(int,float))
    self.assertEqual(c.post('/controller/get',json={'chat_id':'b','id':tid}).status_code,400)
    async def fake_start(**kw):return {}
    async def fake_open(url,**kw):return {'url':url,'title':'Example','text':'Fixture page'}
    control=app.state.engine.tools.control;control.start=fake_start;control.open=fake_open
    payload={'id':tid,'chat_id':'a','action_id':'1','kind':'open','args':{'url':'https://example.com'}}
    self.assertEqual(c.post('/controller/action',json=payload).status_code,200)
    self.assertEqual(c.post('/controller/action',json=payload).status_code,400)
    end=c.post('/controller/finish',json={'id':tid,'chat_id':'a','status':'observed'});self.assertEqual(end.status_code,200,end.text)
    self.assertEqual(end.json()['task_id'],tid);self.assertFalse(end.json()['requested_satisfied'])
    ctx=c.post('/controller/context',json={'chat_id':'a','query':'Fixture'});self.assertEqual(ctx.status_code,200,ctx.text);self.assertIn('Fixture page',ctx.json()['pages'][0]['text'])
    self.assertEqual(c.post('/controller/context',json={'chat_id':'b','query':'Fixture'}).json()['pages'],[])
    status=c.post('/controller/status',json={'chat_id':'a','file_query':True});self.assertEqual(status.status_code,200,status.text);self.assertFalse(status.json()['executed']);self.assertIn("haven't saved a file",status.json()['assistant_reply'])
    c.post('/controller/start',json={'chat_id':'a','goal':'Read again','request_id':'two'})
    cancelled=c.post('/agent/unified-cancel',json={'chat_id':'a'});self.assertEqual(cancelled.status_code,200,cancelled.text);self.assertTrue(cancelled.json()['cancelled'])
    self.assertEqual(c.get('/agent/unified-progress?chat_id=a').json()['status'],'cancelled')
if __name__=='__main__':unittest.main()
