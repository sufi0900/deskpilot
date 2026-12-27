import hashlib
import json
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import AsyncMock
from agent.personal_tabs import personal_tabs
from agent.chrome_control import atomic_write


class PageNoteBridge(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.text = 'Start\n' + ('A🌱β' * 13000) + '\nFinal paragraph.'
        self.digest = hashlib.sha256(self.text.encode()).hexdigest()
        self.tab = dict(id=5, windowId=2, active=True, windowFocused=True,
                        title='Two rivers', url='https://example.org/rivers', url_key='e'*64)
        self.profile('a', [self.tab])
        self.chrome = AsyncMock()
        self.chrome.run.side_effect = self.packet

    def profile(self, key, tabs):
        now = time.time()
        cid = key * 36
        atomic_write(self.root/'browser-connections'/cid/'snapshot.json', dict(
            connection_id=cid, browser_session_id=cid, updated=now, connected_at=now,
            sharing=True, control=False, tabs=tabs))

    def packet(self, kind, target, data, *, bound):
        spec = json.loads(data)
        self.assertEqual(kind, 'read')
        self.assertEqual(bound[1]['id'], self.tab['id'])
        start = spec['offset']
        return dict(verified=True,tab_id=5,window_id=2,content=dict(
            scope='page_note',offset=start,total=len(self.text), sha256=self.digest,document='d1',
            text=self.text[start:start+16000],title='Two rivers'))

    async def test_complete_current_page_across_packets(self):
        r = await personal_tabs(self.root,self.chrome,dict(operation='note'))
        self.assertEqual(self.text,r['text'])
        self.assertEqual(self.chrome.run.await_count,3)

    async def test_ambiguous_then_selected_by_exact_profile_identity(self):
        self.profile('b',[self.tab])
        r = await personal_tabs(self.root,self.chrome,dict(operation='note',query='rivers'))
        self.assertFalse(r['ok'])
        self.chrome.run.assert_not_awaited()
        choice=r['tab_choices'][1]
        r=await personal_tabs(self.root,self.chrome,dict(operation='note', choice=choice))
        self.assertEqual(r['sha256'],self.digest)
        self.assertEqual(self.chrome.run.call_args.kwargs['bound'][0]['connection_id'],choice['connection'])

    async def test_changed_document_blocks_partial_save(self):
        def changed(*args,**kwargs):
            p=self.packet(*args,**kwargs)
            if p['content']['offset']:p['content']['document']='d2'
            return p
        self.chrome.run.side_effect=changed
        with self.assertRaisesRegex(ValueError,'changed'):
            await personal_tabs(self.root,self.chrome,dict(operation='note',query='rivers'))

    async def test_short_or_corrupt_result_fails(self):
        self.digest='0'*64
        with self.assertRaisesRegex(ValueError,'verified'):
            await personal_tabs(self.root,self.chrome,dict(operation='note',query='rivers'))

    async def test_stale_extension_never_saves_its_preview(self):
        self.chrome.run.side_effect=None
        self.chrome.run.return_value=dict(verified=True,tab_id=5,window_id=2,content={'text':'preview'})
        with self.assertRaisesRegex(ValueError,'Reload'):
            await personal_tabs(self.root,self.chrome,dict(operation='note'))

if __name__=='__main__': unittest.main()
