"""Real filesystem adapter + SQLite/actual Engine methods, isolated from Windows startup."""
import asyncio,tempfile,unittest
from pathlib import Path
from agent.tools import Tools
from agent.contracts import Plan,Step
from test_startup_migration import engine_class

class WorkspaceTools(Tools):
    def __init__(self,root):
        self.workspace=Path(root)/'Workspace';self.workspace.mkdir();self.calls=[];self.tamper=False
    async def run(self,step):
        self.calls.append(step.tool)
        if self.tamper and step.tool=='file.read':self.path(step.target).write_text('changed',encoding='utf-8')
        return await super().run(step)
    async def close(self):pass

class SandboxTests(unittest.TestCase):
    def test_review_then_real_write_read_and_restart_proof(self):
        async def run(root):
            tools=WorkspaceTools(root);Engine=engine_class();Engine.start.__globals__['Plan']=Plan;e=Engine(root,tools=tools)
            t=e.prepare_sandbox();self.assertEqual(t['status'],'review');self.assertEqual(list(tools.workspace.iterdir()),[])
            e.start(t['id']);await e.runner;s=e.get(t['id']);self.assertEqual(s['task_record']['state'],'succeeded');self.assertEqual(s['task_record']['progress']['verified_steps'],3)
            out=s['log'][-1]['output'];self.assertEqual(out['sha256'],out['expected_sha256']);self.assertTrue(out['verified']);self.assertEqual(Path(out['path']).read_text(),s['plan']['steps'][-1]['text'])
            self.assertTrue(all(x['capability_binding']['revision_id']==s['task_record']['revision_id'] for x in s['log']))
            await e.close();e=Engine(root,tools=tools);self.assertEqual(e.get(t['id'])['task_record']['state'],'succeeded');await e.close()
        with tempfile.TemporaryDirectory() as d:asyncio.run(run(d))
    def test_changed_contents_fail_without_false_success(self):
        async def run(root):
            tools=WorkspaceTools(root);tools.tamper=True;Engine=engine_class();Engine.start.__globals__['Plan']=Plan;e=Engine(root,tools=tools);t=e.prepare_sandbox();e.start(t['id']);await e.runner;s=e.get(t['id'])
            self.assertEqual(s['status'],'failed');self.assertFalse(s['task_record']['outcome']['requested_satisfied']);self.assertFalse(s['log'][-1]['output']['verified']);self.assertEqual(s['task_record']['progress']['verified_steps'],2);await e.close()
        with tempfile.TemporaryDirectory() as d:asyncio.run(run(d))
    def test_conflict_does_not_overwrite_or_run(self):
        async def run(root):
            tools=WorkspaceTools(root);Engine=engine_class();Engine.start.__globals__['Plan']=Plan;e=Engine(root,tools=tools);t=e.prepare_sandbox();folder=tools.path(t['plan']['steps'][0]['target']);folder.mkdir();sentinel=folder/'keep.txt';sentinel.write_text('keep')
            with self.assertRaisesRegex(ValueError,'Creation conflict'):e.start(t['id'])
            self.assertEqual(tools.calls,[]);self.assertEqual(sentinel.read_text(),'keep');await e.close()
        with tempfile.TemporaryDirectory() as d:asyncio.run(run(d))
    def test_path_escape_and_plain_read(self):
        async def run(root):
            tools=WorkspaceTools(root)
            for target in ('../outside.txt','C:/outside.txt','/outside.txt'):
                with self.assertRaises(ValueError):tools.path(target)
            tools.path('plain.txt').write_text('plain',encoding='utf-8');out=await tools.run(Step(tool='file.read',target='plain.txt'));self.assertEqual(out['text'],'plain');self.assertNotIn('verified',out)
            link=tools.workspace/'link'
            try:link.symlink_to(Path(root),target_is_directory=True)
            except (OSError,NotImplementedError):return
            with self.assertRaisesRegex(ValueError,'Links'):tools.path('link/outside.txt')
        with tempfile.TemporaryDirectory() as d:asyncio.run(run(d))
if __name__=='__main__':unittest.main()
