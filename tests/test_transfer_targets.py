import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from urllib.parse import quote_plus

from agent.browser_control import BrowserControl


class TransferTargets(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.browser = BrowserControl('.')
        self.browser.sync = Mock()
        self.chat = SimpleNamespace(url='https://chatgpt.com/',evaluate=AsyncMock(return_value=1234))
        self.news = SimpleNamespace(url='https://news.ycombinator.com/')
        self.browser.tabs = {'first': self.chat, 'second': self.news}
        self.browser.current = 'first'
        self.ranks = [{'rank': 30, 'title': 'Rank thirty', 'id': '300'}]
        self.google = SimpleNamespace(url='https://www.google.com/')
        self.field = AsyncMock()
        self.field.evaluate.return_value = True
        self.field.input_value.return_value = 'Rank thirty'
        self.google.locator = Mock(return_value=SimpleNamespace(first=AsyncMock(),element_handles=AsyncMock(return_value=[self.field])))

        async def load_results(check, timeout):
            self.google.url += 'search?q=' + quote_plus('Rank thirty')
            self.assertTrue(check(self.google.url))

        async def open_google(url, visible):
            self.assertEqual(url, self.google.url)
            self.browser.tabs['third'] = self.google

        async def observe():
            return {'url':self.browser.page().url, 'ranked_stories':self.ranks,
                    'links':[{'title':f'Unrelated link {i}'} for i in range(25)]}

        self.google.wait_for_url = load_results
        self.browser.open = AsyncMock(side_effect=open_google)
        self.browser.observe = observe

    async def test_exact_transfer(self):
        copied = await self.browser.copy_from_tab('hacker news','30 number line')
        self.assertEqual(copied['copied_text'], 'Rank thirty')
        result = await self.browser.paste_to_tab('google',submit_key='Enter')
        self.assertEqual(result['target_tab_id'], 'third')
        self.assertEqual(result['submission_status'], 'confirmed')
        self.field.fill.assert_awaited_once_with('Rank thirty')
        self.field.press.assert_awaited_once_with('Enter')

    async def test_search_results_confirm_after_interrupted_key_acknowledgement(self):
        self.browser.tabs['third']=self.google
        await self.browser.copy_from_tab('hacker news','30 number line')
        async def dispatch(key):
            self.google.url='https://www.google.com/search?q=Rank+thirty'
            raise TimeoutError('lost acknowledgement')
        self.field.press.side_effect=dispatch
        self.browser.observe=AsyncMock(side_effect=lambda:{'url':self.google.url,'search_results':[{'title':'Visible result','url':'https://source.test/a'}]})
        result=await self.browser.paste_to_tab('google',submit_key='Enter')
        self.assertEqual(result['submission_status'],'confirmed')
        self.assertEqual(result['search_results'][0]['title'],'Visible result')
        self.field.press.assert_awaited_once_with('Enter')

    async def test_missing_rank_does_not_copy(self):
        self.ranks.clear()
        with self.assertRaisesRegex(ValueError,'RANK_UNAVAILABLE'):
            await self.browser.copy_from_tab('second','30 number line')
        self.assertEqual(self.browser.clipboard['history'], [])

    async def test_missing_ambiguous_and_spoofed_targets(self):
        self.browser.tabs['first'].url = 'https://fake.example/?next=google.com'
        self.assertIsNone(self.browser._resolve_tab_key('google'))
        self.assertIsNone(self.browser._resolve_tab_key('42'))
        self.browser.tabs['third'] = self.google
        self.browser.tabs['fourth'] = SimpleNamespace(url='https://google.com/search')
        with self.assertRaisesRegex(ValueError,'AMBIGUOUS_TAB'):
            await self.browser.paste_to_tab('google')
        self.field.fill.assert_not_awaited()

    async def test_enter_failure_and_paste_only(self):
        await self.browser.copy_from_tab('second','30th story')
        result = await self.browser.paste_to_tab('google')
        self.assertEqual(result['submission_status'],'not_requested')
        self.field.press.assert_not_awaited()
        self.field.press.side_effect = TimeoutError()
        result = await self.browser.paste_to_tab('google',submit_key='Enter')
        self.assertEqual(result['submission_status'],'unconfirmed')
        self.field.press.assert_awaited_once()

    async def test_changed_chatgpt_draft_is_preserved(self):
        self.chat.wait_for_function=AsyncMock(return_value=SimpleNamespace(as_element=lambda:self.field))
        self.field.evaluate.return_value='A draft typed by the user'
        with self.assertRaisesRegex(ValueError,'DRAFT_CONFLICT'):
            await self.browser.chatgpt_prompt('hi',submit=True,replace_draft={'target_tab_id':'different','destination_url':self.chat.url,'pasted_text':'A draft typed by the user'})
        self.field.fill.assert_not_awaited()
        self.field.press.assert_not_awaited()

    async def test_read_only_continuation_fails_closed_for_stale_or_changed_target(self):
        self.browser.observe = AsyncMock()
        for ref,code in [({'id':'closed','host':'google.com'},'TAB_NOT_FOUND'),
                         ({'id':'first','host':'google.com'},'TARGET_CHANGED')]:
            with self.assertRaisesRegex(ValueError,code):
                await self.browser.inspect_recorded_tab(ref,'Sample')
        self.browser.observe.assert_not_awaited()
        self.browser.open.assert_not_awaited()

    async def test_named_search_engine_receives_the_verified_title_even_with_chatgpt_selected(self):
        for label,host in [('bing','www.bing.com'),('duckduckgo','duckduckgo.com')]:
            with self.subTest(label=label):
                page=SimpleNamespace(url='https://'+host+'/',locator=self.google.locator)
                self.browser.tabs['destination']=page
                self.browser.current='first'
                path='/search' if label=='bing' else '/'
                async def press(key):
                    page.url='https://'+host+path+'?q=Rank+thirty'
                self.field.press.side_effect=press
                page.wait_for_url=AsyncMock()
                self.browser.observe=AsyncMock(side_effect=lambda:{'url':self.browser.page().url,'search_results':[{'title':'Row result','url':'https://source.test/row'}]})
                out=await self.browser.paste_to_tab(label,submit_key='Enter',copied_text='Rank thirty')
                self.assertEqual(out['target_tab_id'],'destination')
                self.assertEqual(out['submission_status'],'confirmed')
                self.assertEqual(out['pasted_text'],'Rank thirty')

    async def test_edit_between_fill_and_key_is_preserved(self):
        self.browser.tabs['third']=self.google
        self.field.input_value.side_effect=['Rank thirty','A manual correction']
        with self.assertRaisesRegex(ValueError,'FIELD_MISMATCH'):
            await self.browser.paste_to_tab('google',submit_key='Enter',copied_text='Rank thirty')
        self.field.press.assert_not_awaited()
