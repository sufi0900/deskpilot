import asyncio
import json
import tempfile
import time
import unittest
from pathlib import Path
from agent.chrome_control import ChromeControl, atomic_write
from agent.personal_tabs import personal_tabs


class TabBridge(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory=tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root=Path(directory.name)
        self.chrome=ChromeControl(self.root,lambda: {})
        self.profile=self.add_profile('a','Work','ChatGPT','https://chatgpt.com/c/1')

    def add_profile(self, char, label, title, url):
        cid=char*36
        path=self.root/'browser-connections'/cid
        now=time.time()
        row=dict(connection_id=cid,browser_session_id=cid,browser_name='Chrome',profile_label=label,
                 updated=now,connected_at=now,control=True,tabs=[dict(id=1,windowId=2,index=0,active=False,
                 title=title,url=url,url_key='1'*64)])
        atomic_write(path/'snapshot.json',row)
        return path

    async def request(self,kind,query):
        return await personal_tabs(self.root,self.chrome,dict(operation=kind,query=query))

    async def test_same_tab_ids_in_different_profiles(self):
        self.add_profile('b','Home','Inbox','https://mail.google.com/')
        self.assertIn('2 matching',(await self.request('count',''))['summary'])
        async def reply():
            cmd=self.profile/'chrome-command.json'
            for _ in range(100):
                if cmd.exists():break
                await asyncio.sleep(.01)
            packet=json.loads(cmd.read_text())
            self.assertEqual(packet['connection_id'],'a'*36)
            atomic_write(self.profile/'chrome-result.json',dict(id=packet['id'],verified=True,ok=True,tab_id=1,window_id=2,content={'window_focused':True}))
        result,_=await asyncio.gather(self.request('select','chatgpt.com'),reply())
        self.assertTrue(result['ok'])

    async def test_ambiguous_target_does_not_dispatch(self):
        self.add_profile('b','Other','ChatGPT','https://chatgpt.com/')
        self.assertFalse((await self.request('close','chatgpt'))['ok'])
        self.assertFalse(list(self.root.rglob('chrome-command.json')))

    async def test_capture_requires_decodable_file_and_matching_identity(self):
        import base64, hashlib, io
        from PIL import Image
        from unittest.mock import AsyncMock
        data=io.BytesIO()
        Image.new('RGB',(100,100),'green').save(data,'JPEG')
        packet=dict(verified=True,tab_id=1,window_id=2,content={'jpeg':base64.b64encode(data.getvalue()).decode()})
        self.chrome.run=AsyncMock(return_value=packet)
        result=await self.request('capture','chatgpt')
        path=Path(result['artifact']['path'])
        self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(),result['artifact']['sha256'])
        self.chrome.run.return_value={**packet,'window_id':99}
        with self.assertRaises(ValueError):await self.request('capture','chatgpt')
        self.assertEqual(len(list(path.parent.iterdir())),1)

    async def test_disconnected_sharing_disabled_and_truncated(self):
        path=self.profile/'snapshot.json'
        row=json.loads(path.read_text())
        for change in [dict(updated=0),dict(sharing=False),dict(inventory_truncated=True)]:
            atomic_write(path,{**row,**change})
            self.assertFalse((await self.request('select','chatgpt'))['ok'])


if __name__=='__main__':
    unittest.main()
