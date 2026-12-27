"""Bounded local ownership and cancellation tests; no model/desktop actions."""
import asyncio,json,subprocess,sys,tempfile,unittest
from pathlib import Path
from agent.contracts import Plan
from test_startup_migration import engine_class,ROOT

class ReadTools:
    def __init__(self):self.calls=[];self.entered=asyncio.Event();self.hold=asyncio.Event();self.suppress=False
    def preflight(self,plan):pass
    async def run(self,step):
        self.calls.append(step.tool)
        if len(self.calls)==1:return {'windows':[]}
        self.entered.set()
        try:await self.hold.wait()
        except asyncio.CancelledError:
            if not self.suppress:raise
        return {'windows':[]}
    async def close(self):pass

class RecoveryTests(unittest.TestCase):
    def engine(self,root,tools):
        Engine=engine_class();Engine.start.__globals__['Plan']=Plan;return Engine(root,tools=tools)
    def test_duplicate_engine_denied_before_task_migration(self):
        async def run(root):
            e=self.engine(root,ReadTools());t=e.save_plan(Plan(summary='Read',steps=[{'tool':'windows.list'}]),'Read','fixture');before=e.db.execute('SELECT data FROM tasks').fetchall()
            with self.assertRaisesRegex(ValueError,'ENGINE_ALREADY_RUNNING'):self.engine(root,ReadTools())
            self.assertEqual(e.db.execute('SELECT data FROM tasks').fetchall(),before);await e.close();new=self.engine(root,ReadTools());self.assertEqual(new.get(t['id'])['status'],'review');await new.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
    def test_failed_startup_releases_lock(self):
        import sqlite3
        async def run(root):
            db=sqlite3.connect(Path(root)/'tasks.sqlite3');db.execute('CREATE TABLE tasks(id TEXT PRIMARY KEY,data TEXT)');db.execute('INSERT INTO tasks VALUES(?,?)',('bad','invalid-json'));db.commit();db.close()
            with self.assertRaises(json.JSONDecodeError):self.engine(root,ReadTools())
            db=sqlite3.connect(Path(root)/'tasks.sqlite3');db.execute('DELETE FROM tasks');db.commit();db.close()
            e=self.engine(root,ReadTools());await e.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
    def test_stop_before_worker_starts_persists_cancel_without_effects(self):
        async def run(root):
            tools=ReadTools();e=self.engine(root,tools);t=e.save_plan(Plan(summary='Read',steps=[{'tool':'windows.list'}]),'Read','fixture');e.start(t['id']);await e.stop();saved=e.get(t['id'])
            self.assertEqual(tools.calls,[]);self.assertEqual(saved['status'],'cancelled');self.assertEqual(saved['execution_attempt']['state'],'ended');self.assertTrue(saved['task_record']['cancellation']['requested']);self.assertFalse(saved['task_record']['outcome']['requested_satisfied']);await e.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
    def cancelled_inflight(self,suppress):
        async def run(root):
            tools=ReadTools();tools.suppress=suppress;e=self.engine(root,tools);t=e.save_plan(Plan(summary='Three reads',steps=[{'tool':'windows.list'}]*3),'Read','fixture');e.start(t['id']);await asyncio.wait_for(tools.entered.wait(),2);await asyncio.wait_for(e.stop(),2);saved=e.get(t['id'])
            self.assertEqual(len(tools.calls),2);self.assertEqual(saved['status'],'cancelled');self.assertEqual([x['status'] for x in saved['log']],['completed','uncertain']);self.assertEqual(saved['task_record']['progress']['verified_steps'],1);self.assertTrue(saved['task_record']['reconciliation_required']);self.assertFalse(saved['task_record']['cancellation']['effects_rolled_back']);self.assertEqual(saved['result'],'')
            with self.assertRaisesRegex(ValueError,'cannot be replayed'):e.start(t['id'])
            await e.close();e=self.engine(root,tools);self.assertEqual(e.get(t['id'])['status'],'cancelled');self.assertEqual(len(tools.calls),2);await e.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
    def test_inflight_cancellation_preserves_prior_proof_and_blocks_next_step(self):self.cancelled_inflight(False)
    def test_adapter_suppressing_cancel_cannot_publish_success_or_start_next_step(self):self.cancelled_inflight(True)
    def test_process_crash_releases_ownership_and_requires_reconciliation(self):
        code="""
import sys
sys.path.insert(0,'tests')
from test_startup_migration import engine_class
from agent.contracts import Plan
class Tools:
 def preflight(self,plan):pass
Engine=engine_class();Engine.start.__globals__['Plan']=Plan
e=Engine(sys.argv[1],tools=Tools())
t=e.save_plan(Plan(summary='Interrupted read',steps=[{'tool':'windows.list'}]),'Read','fixture')
t['status']='running';t['log']=[{'status':'running','step_index':0,'tool':'windows.list'}];e.store(t)
print(t['id'],flush=True)
sys.stdin.readline()
"""
        with tempfile.TemporaryDirectory() as root:
            child=subprocess.Popen([sys.executable,'-u','-c',code,root],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
            try:
                task_id=child.stdout.readline().strip();self.assertEqual(len(task_id),24)
                with self.assertRaisesRegex(ValueError,'ENGINE_ALREADY_RUNNING'):self.engine(root,ReadTools())
                child.kill();child.wait(timeout=5)
                async def check():
                    tools=ReadTools();e=self.engine(root,tools);saved=e.get(task_id);self.assertEqual(saved['status'],'interrupted');self.assertTrue(saved['task_record']['reconciliation_required']);self.assertEqual(tools.calls,[])
                    with self.assertRaisesRegex(ValueError,'cannot be replayed'):e.start(task_id)
                    await e.close()
                asyncio.run(check())
            finally:
                if child.poll() is None:child.kill();child.wait(timeout=5)
                for stream in (child.stdin,child.stdout,child.stderr):stream.close()
if __name__=='__main__':unittest.main()
