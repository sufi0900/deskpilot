import asyncio,sqlite3,sys,unittest
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from agent.task_controller import TaskController
class ContextTests(unittest.IsolatedAsyncioTestCase):
 def setUp(self):
  self.db=sqlite3.connect(':memory:')
  async def start(**kw):return {}
  async def opened(url,**kw):return {'url':url,'text':('unrelated text '*800)+'Emblem: national symbol. Anthem: national song.','title':'Captured page','text_truncated':True}
  self.c=TaskController(SimpleNamespace(db=self.db,tools=SimpleNamespace(control=SimpleNamespace(start=start,open=opened,bind_chat_profile=lambda _:None))))
 def tearDown(self):self.db.close()
 async def test_relevant_page_evidence_survives_later_blocked_task(self):
  r=self.c.start('a','Read page','1');await self.c.act(r['id'],'a','open','open',{'url':'https://example.com'});self.c.finish(r['id'],'a','observed')
  b=self.c.start('a','Create image','2');self.c.finish(b['id'],'a','blocked')
  packet=self.c.context('a','Explain Emblem Anthem');self.assertFalse(packet['fresh']);self.assertIn('Emblem',packet['pages'][0]['text']);self.assertLessEqual(len(packet['pages'][0]['text']),2800)
  self.assertEqual(self.c.context('b','Explain Emblem')['pages'],[])
  self.assertEqual(self.c.latest('a')['id'],b['id'])
 def test_retry_blocker_is_not_new_execution(self):
  r=self.c.start('a','Create image','1');self.c.finish(r['id'],'a','blocked')
  result=self.c.status('a',r['id'],retry=True);self.assertFalse(result['executed']);self.assertIn('not launched another attempt',result['assistant_reply'])
if __name__=='__main__':unittest.main()
