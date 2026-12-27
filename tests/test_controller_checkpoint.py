import sys,sqlite3,tempfile,asyncio,unittest
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.task_controller import TaskController
class Test(unittest.IsolatedAsyncioTestCase):
 async def test_state_and_replay(self):
  db=sqlite3.connect(':memory:')
  async def started(*a,**k):return {}
  async def opened(*a,**k):return {'url':'https://example.com','text':'Example'}
  c=TaskController(SimpleNamespace(db=db,tools=SimpleNamespace(control=SimpleNamespace(bind_chat_profile=lambda c:None,start=started,open=opened))))
  r=c.start('a','Read example');out=await c.act(r['id'],'a','1','open',{'url':'https://example.com'})
  self.assertEqual(out['text'],'Example')
  with self.assertRaises(ValueError):await c.act(r['id'],'a','1','open',{})
  with self.assertRaises(ValueError):c.get(r['id'],'b')
  with self.assertRaises(ValueError):await c.act(r['id'],'a','2','upload',{})
  d=TaskController(c.engine);self.assertEqual(d.get(r['id'],'a')['status'],'interrupted')
  await d.cancel('a');db.close()
if __name__=='__main__':unittest.main()
