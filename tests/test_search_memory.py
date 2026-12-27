import sqlite3
import unittest
from types import SimpleNamespace
from agent.task_controller import TaskController
from agent.search_memory import search_evidence

PASTE={'kind':'paste_to_tab','status':'observed','args':{'target':'search box'},'result':{
    'verified':True,'target_tab_id':'tab-G','url':'https://www.google.com/','destination_url':'https://www.google.com/',
    'pasted_text':'A\nquery','submission_status':'not_requested'}}


class SearchMemoryTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        self.controller=TaskController(SimpleNamespace(db=self.db,tools=SimpleNamespace(control=None)))
    def tearDown(self):
        self.db.close()
    def save_draft(self, value=None):
        r=self.controller.start('a','paste headline')
        r['actions']={'a':{**PASTE,'result':{**PASTE['result'],'pasted_text':value or PASTE['result']['pasted_text']}}}
        r['status']='observed'
        self.controller.save(r)
        return r
    async def test_migrates_older_history_once_and_keeps_search_after_unrelated_work(self):
        first=self.save_draft()
        for i in range(26):
            r=self.controller.start('a','unrelated '+str(i))
            self.controller.finish(r['id'],'a','blocked')
        # Simulate a database whose older release has no search index.
        self.db.execute('DELETE FROM controller_search_focus')
        memory=self.controller.context('a','what I typed into Google')
        self.assertNotEqual(memory['last_task']['task_id'],first['id'])
        self.assertEqual(memory['last_search']['query'],'A query')
        self.assertEqual(memory['last_search']['task_id'],first['id'])
        self.assertIsNone(self.controller.context('b')['last_search'])
        reopened=TaskController(SimpleNamespace(db=self.db,tools=SimpleNamespace(control=None)))
        self.assertEqual(reopened.latest_search('a'),memory['last_search'])
    async def test_stale_plan_cannot_submit_an_old_draft(self):
        earlier=self.save_draft('first')
        current=self.save_draft('second')
        stale=self.controller.start('a','use the prior plan')
        with self.assertRaisesRegex(ValueError,'TARGET_CHANGED'):
            await self.controller.act(stale['id'],'a','key','key',{'key':'Enter','source_task_id':earlier['id']})
        self.assertEqual(self.controller.get(stale['id'],'a')['actions'],{})
        self.assertEqual(self.controller.latest_search('a')['task_id'],current['id'])
    async def test_partial_and_uncertain_observations_do_not_confirm_submission(self):
        first=self.save_draft('C++')
        anchor=self.controller.latest_search('a')
        def stage(kind,status,out):
            r={'id':first['id'],'bound_search':anchor,'actions':{'a':{'kind':kind,'status':status,'args':{'source_task_id':first['id']},'result':out}}}
            return search_evidence(r)
        self.assertEqual(stage('key','dispatched',{})['stage'],'uncertain')
        wrong=stage('inspect_task_page','observed',{'url':'https://www.google.com/search?q=C%23','search_results':[{}]})
        self.assertEqual(wrong['stage'],'changed')
        seen=stage('key','observed',{'url':'https://www.google.com/search?q=C%2B%2B','search_results':[{}],'key_dispatched':False})
        self.assertEqual(seen['stage'],'results')
        self.assertFalse(seen['attempted'])
