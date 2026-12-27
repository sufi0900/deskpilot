import hashlib
import sqlite3
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

from agent.action_outcome import wait_for_observation
from agent.chat_outcome import observe_chat_outcome
from agent.task_controller import TaskController, task_focus


class OutcomeTests(unittest.IsolatedAsyncioTestCase):
    async def test_read_only_wait_handles_navigation_then_delayed_observation(self):
        observe=AsyncMock(side_effect=[RuntimeError('execution context destroyed'),{}, {'ready':True}])
        self.assertEqual(await wait_for_observation(observe,lambda r:r.get('ready'),0.3,0.001),{'ready':True})
        self.assertEqual(observe.await_count,3)

    async def test_old_record_requires_the_original_thread_and_unique_pair(self):
        page=SimpleNamespace(url='https://chatgpt.com/uc/original',evaluate=AsyncMock())
        page.evaluate.return_value={'path':'/uc/original','matched':True,'count':1,'reply':'The actual answer.','complete':True}
        anchor={'thread_path':'/uc/original'}
        result=await observe_chat_outcome(page,'hi',anchor,timeout=0.1)
        self.assertEqual(result['submission_status'],'visible_pair')
        self.assertEqual(result['reply_text'],'The actual answer.')
        page.evaluate.return_value['count']=2
        self.assertEqual((await observe_chat_outcome(page,'hi',anchor,timeout=0.01))['submission_status'],'unconfirmed')
        page.url='https://chatgpt.com/uc/some-other-thread'
        with self.assertRaisesRegex(ValueError,'TARGET_CHANGED'):
            await observe_chat_outcome(page,'hi',anchor)

    async def test_streaming_deadline_preserves_actual_text_and_confirmed_send(self):
        page=SimpleNamespace(url='https://chatgpt.com/c/chat',evaluate=AsyncMock(return_value={
            'path':'/c/chat','matched':True,'count':1,'reply':'First part','streaming':True}))
        out=await observe_chat_outcome(page,'something',{'origin_path':'/c/chat','occurrence':1},timeout=0.03)
        self.assertEqual((out['submission_status'],out['reply_state'],out['reply_text']),('confirmed','partial','First part'))

    async def test_file_recheck_reads_only_the_original_artifact(self):
        with tempfile.TemporaryDirectory() as tmp, sqlite3.connect(':memory:') as db:
            c=TaskController(SimpleNamespace(db=db,tools=SimpleNamespace(control=None)))
            path=Path(tmp)/'Example note.txt'
            path.write_bytes(b'one')
            original=c.start('chat-a','save the note','1')
            original['status']='observed'
            original['artifacts']=[{'kind':'saved_disk_file','path':str(path),'filename':path.name,'verified':True,'bytes':3,'sha256':hashlib.sha256(b'one').hexdigest()}]
            c.save(original)
            previous=original
            for i,state in enumerate(['matches','changed','unavailable']):
                if state=='changed':path.write_bytes(b'two')
                if state=='unavailable':path.unlink()
                check=c.start('chat-a','try again',str(i+10))
                result=await c.act(check['id'],'chat-a','check','inspect_output',{'source_task_id':previous['id']})
                self.assertEqual(result['file_state'],state)
                c.finish(check['id'],'chat-a','observed')
                self.assertEqual(task_focus(c.get(check['id'],'chat-a'))['output_name'],path.name)
                previous=check
            other=c.start('chat-b','try again','x')
            with self.assertRaisesRegex(ValueError,'TASK_NOT_FOUND'):
                await c.act(other['id'],'chat-b','check','inspect_output',{'source_task_id':original['id']})

    async def test_search_postcondition_waits_for_headings_and_handles_late_human_check(self):
        from agent.browser_control import BrowserControl
        browser=BrowserControl('.')
        address='https://www.google.com/search?q=solar'
        page=SimpleNamespace(url=address)
        browser.page=lambda:page
        first={'url':address}
        browser.observe=AsyncMock(side_effect=[first,{**first,'search_results':[{'title':'Solar atlas'}]}])
        out=await browser.wait_search_results(page,'solar',first)
        self.assertEqual(out['search_results'][0]['title'],'Solar atlas')
        self.assertEqual(browser.observe.await_count,2)
        browser.observe=AsyncMock(return_value={'url':'https://www.google.com/sorry/index'})
        out=await browser.wait_search_results(page,'solar',first)
        self.assertEqual(out['page_state'],'bot_or_verification_gate')

    async def test_unavailable_thread_labels_previously_seen_reply_as_past(self):
        with sqlite3.connect(':memory:') as db:
            c=TaskController(SimpleNamespace(db=db,tools=SimpleNamespace(control=None)))
            record=c.start('a','check again')
            record.update(status='failed',error_code='TAB_NOT_FOUND',read_anchor={'delivery':{'last_reply':'Hello from earlier.'}})
            text=c.receipt(record)['assistant_reply']
            self.assertIn('could not find',text)
            self.assertIn('last reply I saw there',text)
            self.assertIn('> Hello from earlier.',text)
