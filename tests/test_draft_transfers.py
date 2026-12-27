import json
import sqlite3
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

from agent.task_controller import TaskController


class DraftTransfers(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.browser=SimpleNamespace(bind_chat_profile=lambda _:None,start=AsyncMock(),context=True,
                                     _launched_profile=None,active_profile=None,paste_to_tab=AsyncMock(),
                                     chatgpt_prompt=AsyncMock())
        self.engine=SimpleNamespace(db=self.db,tools=SimpleNamespace(control=self.browser))
        self.controller=TaskController(self.engine)

    def legacy_draft(self,task,text,chat='a'):
        observed={'url':'https://chatgpt.com/','destination_url':'https://chatgpt.com/',
                  'target_tab_id':'original','pasted_text':text,'verified':True,'submission_status':'not_requested'}
        record={'id':task,'chat_id':chat,'created_at':1,'status':'observed','goal':'Leave a draft','events':[],
                'actions':{'old':{'kind':'chatgpt_prompt','args':{'submit':False},'status':'observed','result':observed}}}
        with self.db:
            self.db.execute('INSERT INTO controller_tasks VALUES(?,?,?)',(task,chat,json.dumps(record)))

    async def test_upgrade_after_many_tasks_and_cross_chat_draft_ids(self):
        self.legacy_draft('legacy','First line\nStraße – 世界')
        for n in range(30):
            task=self.controller.start('a','unrelated read',str(n))
            self.controller.finish(task['id'],'a','blocked')
        self.legacy_draft('foreign','Someone else’s draft','b')
        self.assertEqual(self.controller.context('a')['last_composer']['task_id'],'legacy')
        self.assertEqual(self.controller.context('b')['last_composer']['task_id'],'foreign')
        request=self.controller.start('b','send draft')
        with self.assertRaisesRegex(ValueError,'DRAFT_CHANGED'):
            await self.controller.act(request['id'],'b','x','chatgpt_prompt',{'draft_task_id':'legacy','submit':True})
        self.browser.chatgpt_prompt.assert_not_called()
        request=self.controller.start('a','send draft')
        self.browser.chatgpt_prompt.return_value={'url':'https://chatgpt.com/c/one','verified':True,
            'pasted_text':'First line\nStraße – 世界','submission_status':'confirmed','target_tab_id':'original'}
        await self.controller.act(request['id'],'a','x','chatgpt_prompt',{'draft_task_id':'legacy','submit':True})
        msg=self.browser.chatgpt_prompt.await_args
        self.assertEqual(msg.args[0],'First line\nStraße – 世界')
        self.assertEqual(msg.kwargs['submit_draft']['id'],'original')
        self.controller.finish(request['id'],'a','observed')
        self.controller=TaskController(self.engine)
        request=self.controller.start('a','repeat')
        with self.assertRaisesRegex(ValueError,'DRAFT_CHANGED'):
            await self.controller.act(request['id'],'a','x','chatgpt_prompt',{'draft_task_id':'legacy','submit':True})
        self.assertEqual(self.browser.chatgpt_prompt.await_count,1)

    async def test_newer_draft_and_mixed_literal_are_rejected_before_dispatch(self):
        self.legacy_draft('old','one')
        self.legacy_draft('new','two')
        for args in [{'draft_task_id':'old','submit':True},{'draft_task_id':'new','submit':True,'text':'the typed msg'},
                     {'draft_task_id':'new','submit':True,'copy_task_id':'old'}]:
            task=self.controller.start('a','attempt')
            with self.assertRaisesRegex(ValueError,'DRAFT_CHANGED'):
                await self.controller.act(task['id'],'a','1','chatgpt_prompt',args)
        self.browser.chatgpt_prompt.assert_not_called()

    async def test_paste_uses_this_tasks_observed_copy_even_after_clipboard_changes(self):
        task=self.controller.start('a','copy a row and search')
        self.browser.copy_from_tab=AsyncMock(return_value={'url':'https://news.ycombinator.com/',
                    'copied_text':'Original row','source_story':{'rank':20,'title':'Original row'}})
        tid=task['id']
        await self.controller.act(tid,'a','copy','copy_from_tab',{'tab_id':'hacker news','target':'20 line'})
        self.browser.clipboard={'text':'Unrelated clipboard content'}
        self.browser.paste_to_tab.return_value={'url':'https://www.google.com/','verified':True,'pasted_text':'Original row'}
        await self.controller.act(tid,'a','paste','paste_to_tab',{'tab_id':'google','source_action_id':'copy'})
        self.assertEqual(self.browser.paste_to_tab.await_args.kwargs['copied_text'],'Original row')
        with self.assertRaisesRegex(ValueError,'TARGET_CHANGED'):
            await self.controller.act(tid,'a','unbound','paste_to_tab',{'tab_id':'google','source_action_id':'another-task:1'})
        self.assertEqual(self.browser.paste_to_tab.await_count,1)
