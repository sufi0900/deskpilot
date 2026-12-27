"""Phase 1 negative-outcome regressions; isolated files/SQLite, no live service claims."""
import ast, asyncio, copy, json, os, sqlite3, sys, tempfile, unittest
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from agent.unified_agent_loop import UnifiedAgentLoop
from agent.background_supervisor import BackgroundSupervisor
from agent.commercial_pilot import CommercialPilot
from agent.pipeline_engine import PipelineEngine
from agent.rethink_engine import DynamicRethinkEngine

class Phase1(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.db = sqlite3.connect(':memory:')
        self.engine = SimpleNamespace(root=self.root, db=self.db, tools=SimpleNamespace(workspace=self.root/'Workspace'), history=lambda: [])
        self.loop = UnifiedAgentLoop(self.engine)
    def tearDown(self):
        self.db.close(); self.tmp.cleanup()
    async def test_image_does_not_create_substitute(self):
        r = await self.loop.execute_turn('a', 'Open ChatGPT and create one AI SEO visual and download it to D drive')
        self.assertEqual(r['status'], 'blocked'); self.assertFalse(r['requested_satisfied'])
        self.assertEqual(list(self.root.rglob('*')), [])
    async def test_video_and_unknown_goal_block(self):
        for prompt in ['Create a video and save it', 'Archive ten Gmail newsletters']:
            r = await self.loop.execute_turn('a', prompt)
            self.assertEqual(r['status'], 'blocked'); self.assertEqual(list(self.root.rglob('*')), [])
    async def test_missing_browser(self):
        r = await self.loop.execute_turn('a', 'Open ChatGPT')
        self.assertEqual(r['status'], 'blocked'); self.assertFalse(r['requested_satisfied'])
    async def test_navigation_requires_matching_observation(self):
        async def opened(url, **kwargs):return {'url':url}
        self.engine.tools.control = SimpleNamespace(bind_chat_profile=lambda cid:None,open=opened)
        r = await self.loop.execute_turn('a', 'Open https://example.com/page')
        self.assertTrue(r['requested_satisfied']);self.assertEqual(r['evidence']['kind'], 'navigation_observation')
        async def redirected(url, **kwargs):return {'url':'https://example.com/login'}
        self.engine.tools.control.open = redirected
        r = await self.loop.execute_turn('a', 'Open https://example.com/page')
        self.assertFalse(r['requested_satisfied'])
    async def test_browser_exception_never_success(self):
        async def error(*args, **kwargs):raise RuntimeError('test')
        self.engine.tools.control = SimpleNamespace(bind_chat_profile=lambda cid:None,open=error)
        r = await self.loop.execute_turn('a', 'Open ChatGPT')
        self.assertEqual(r['status'], 'failed');self.assertFalse(self.loop.get_live_progress('a')['active'])
    async def test_legacy_and_corrupt_files_not_blessed(self):
        f=self.root/'image.png';f.write_bytes(b'not a PNG')
        m=self.loop.memory_store.get('a');m['last_execution_receipt']={'status':'completed','saved_files':[{'saved_file':str(f),'sha256':'oldhash'}],'assistant_reply':'Saved successfully'};self.loop.memory_store.save('a',m)
        for _ in range(2):
            r=await self.loop.execute_turn('a','where u save it?')
            self.assertEqual(r['status'],'unverified');self.assertNotIn('valid PNG',r['assistant_reply'])
        self.assertEqual(f.read_bytes(),b'not a PNG')
    async def test_cancel_cleans_progress(self):
        began=asyncio.Event()
        async def waiting(*a,**kw):began.set();await asyncio.Future()
        self.engine.tools.control=SimpleNamespace(bind_chat_profile=lambda cid:None,open=waiting)
        t=asyncio.create_task(self.loop.execute_turn('a','Open ChatGPT'));await began.wait()
        self.assertTrue((await self.loop.cancel('a'))['cancelled']);self.assertTrue(t.cancelled())
        self.assertEqual(self.loop.get_live_progress('a')['status'],'cancelled');self.assertFalse(self.loop.get_live_progress('a')['active'])
    async def test_pipeline_and_rethink_no_effects(self):
        p=PipelineEngine(self.engine);rec=p.compile_multi_stage_pipeline('create and upload')
        r=await p.execute_pipeline_simulation(rec['id']);self.assertEqual(r['status'],'blocked')
        self.assertEqual(p.record_wait_heartbeat(rec['id'],3,100)['status'],'blocked')
        r=DynamicRethinkEngine(self.engine).execute_interleaved_rethink_workflow()
        self.assertEqual(r['status'],'blocked');self.assertEqual(list((self.root/'Workspace').rglob('*')),[])
    async def test_qualification_not_automatic(self):
        sup=BackgroundSupervisor(self.engine);r=sup.run_soak_qualification()
        self.assertFalse(r['passed']);self.assertEqual(sum(x['passed'] is None for x in r['scenarios']),4)
        r=CommercialPilot(self.engine,sup).run_grand_qualification()
        self.assertFalse(r['all_gates_passed']);self.assertEqual(r['status'],'blocked')
    async def test_local_staging_not_remote_draft(self):
        sup=BackgroundSupervisor(self.engine)
        draft=sup.stage_authenticated_draft({'to':'test@example.com','subject':'Test','body':'Local only'})
        self.assertFalse(draft['draft_saved']);self.assertFalse(draft['remote_saved']);self.assertTrue(draft['local_staged'])
        sched=sup.create_schedule('Test','Read example.com')
        self.assertFalse(sched['runtime_scheduler_available']);self.assertEqual(sched['last_status'],'stored_not_running')
    async def test_readiness_endpoint_is_blocked(self):
        tree=ast.parse((Path(__file__).resolve().parents[1]/'agent/server.py').read_text())
        fn=next(n for n in ast.walk(tree) if isinstance(n,ast.AsyncFunctionDef) and n.name=='release_readiness')
        fn.decorator_list=[];ns={'engine':self.engine}
        exec(compile(ast.Module(body=[fn],type_ignores=[]),'original_readiness_endpoint','exec'),ns)
        self.assertEqual((await ns['release_readiness']())['status'],'blocked')
    async def test_clone_cannot_inherit_success(self):
        m=self.loop.memory_store.get('a');m['last_execution_receipt']={'status':'completed'};self.loop.memory_store.save('a',m)
        self.loop.memory_store.clone_to_sibling('a','b')
        self.assertIsNone(self.loop.memory_store.get('b')['last_execution_receipt'])
    async def test_reconciliation_cannot_manufacture_evidence(self):
        tree=ast.parse((Path(__file__).resolve().parents[1]/'agent/core.py').read_text())
        cls=next(n for n in tree.body if isinstance(n,ast.ClassDef) and n.name=='Engine')
        fn=next(n for n in cls.body if isinstance(n,ast.FunctionDef) and n.name=='reconcile_write')
        ns={};exec(compile(ast.Module(body=[fn],type_ignores=[]),'original_reconcile_write','exec'),ns)
        task={'status':'dispatched','log':[{'status':'uncertain'}],'reconciliation':'required'};before=copy.deepcopy(task)
        fake=SimpleNamespace(get=lambda id:task,store=lambda t:self.fail('must not mutate'))
        with self.assertRaisesRegex(ValueError,'RECONCILIATION_EVIDENCE_REQUIRED'):
            ns['reconcile_write'](fake,'a',step_index=999,observed_state='verified')
        self.assertEqual(task,before)

if __name__=='__main__':unittest.main()
