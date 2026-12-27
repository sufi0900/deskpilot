import ast,asyncio,copy,tempfile,unittest
from pathlib import Path
from agent.contracts import Plan
from test_startup_migration import engine_class,ROOT
from test_sandbox_workflow_unit import WorkspaceTools

class RevisionTests(unittest.TestCase):
    def seed(self,root):
        Engine=engine_class();Engine.start.__globals__['Plan']=Plan;e=Engine(root,tools=WorkspaceTools(root));return e,e.prepare_sandbox()
    def changed(self,t):
        p=copy.deepcopy(t['plan']);old=p['steps'][0]['target'];new=old+'-changed'
        for s in p['steps']:s['target']=s['target'].replace(old,new)
        p['summary']='Create corrected sandbox note';return p
    def test_revision_preserves_old_plan_and_stale_approval_cannot_run(self):
        async def run(root):
            e,t=self.seed(root);old=copy.deepcopy(t);r1=t['task_record']['revision_id'];updated=e.revise_review(t['id'],expected_revision=r1,goal='Use corrected sandbox name',plan=self.changed(t));r2=updated['task_record']['revision_id'];self.assertNotEqual(r1,r2);self.assertEqual(updated['task_record']['revisions'][0]['plan'],old['plan']);self.assertEqual(updated['task_record']['progress']['verified_steps'],0);self.assertEqual(list(e.tools.workspace.iterdir()),[])
            self.assertNotEqual(updated['requirements'][0]['target_id'],old['requirements'][0]['target_id'])
            with self.assertRaisesRegex(ValueError,'STALE_TASK_REVISION'):e.start(t['id'],expected_revision=r1)
            self.assertEqual(e.tools.calls,[]);e.start(t['id'],expected_revision=r2);await e.runner;s=e.get(t['id']);self.assertEqual(s['task_record']['state'],'succeeded');self.assertFalse(e.tools.path(old['plan']['steps'][0]['target']).exists());self.assertTrue(e.tools.path(updated['plan']['steps'][1]['target']).is_file());await e.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
    def test_invalid_revision_changes_do_not_modify_stored_task(self):
        async def run(root):
            e,t=self.seed(root);revision=t['task_record']['revision_id'];before=e.db.execute('SELECT data FROM tasks').fetchall();p=self.changed(t);e.tools.path(p['steps'][0]['target']).mkdir()
            with self.assertRaisesRegex(ValueError,'Creation conflict'):e.revise_review(t['id'],expected_revision=revision,goal='changed',plan=p)
            for plan,goal in [({'summary':'empty','steps':[]},'changed'),(t['plan'],''),({'summary':'bad','steps':[{'tool':'shell.execute'}]},'bad')]:
                with self.assertRaises(ValueError):e.revise_review(t['id'],expected_revision=revision,goal=goal,plan=plan)
            self.assertEqual(e.db.execute('SELECT data FROM tasks').fetchall(),before);await e.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
    def test_busy_stale_and_executed_tasks_cannot_be_edited(self):
        async def run(root):
            e,t=self.seed(root);revision=t['task_record']['revision_id'];e.planning=True
            with self.assertRaisesRegex(ValueError,'TASK_BUSY'):e.revise_review(t['id'],expected_revision=revision,goal='new',plan=t['plan'])
            e.planning=False
            with self.assertRaisesRegex(ValueError,'STALE_TASK_REVISION'):e.revise_review(t['id'],expected_revision='old',goal='new',plan=t['plan'])
            for status in ['running','completed','cancelled','interrupted','failed']:
                t['status']=status;e.store(t)
                with self.assertRaisesRegex(ValueError,'TASK_REVISION_BLOCKED'):e.revise_review(t['id'],expected_revision=revision,goal='new',plan=t['plan'])
            t['status']='review';t['log']=[{'status':'uncertain'}];e.store(t)
            with self.assertRaisesRegex(ValueError,'TASK_REVISION_BLOCKED'):e.revise_review(t['id'],expected_revision=revision,goal='new',plan=t['plan'])
            await e.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
    def test_no_change_is_noop_and_revision_survives_restart(self):
        async def run(root):
            e,t=self.seed(root);revision=t['task_record']['revision_id'];same=e.revise_review(t['id'],expected_revision=revision,goal=t['prompt'],plan=t['plan']);self.assertEqual(len(same['task_record']['revisions']),1)
            changed=e.revise_review(t['id'],expected_revision=revision,goal='new',plan=self.changed(t));await e.close();e=engine_class()(root,tools=object());saved=e.get(t['id']);self.assertEqual(saved['task_record']['revision_id'],changed['task_record']['revision_id']);self.assertEqual(saved['status'],'review');self.assertNotIn('start_receipt',saved);e.db.close();e.runtime_lease.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
    def test_actual_server_handlers_require_revision_and_exact_body(self):
        async def run(root):
            e,t=self.seed(root);tree=ast.parse((ROOT/'agent/server.py').read_text());funcs=[copy.deepcopy(n) for n in ast.walk(tree) if isinstance(n,ast.AsyncFunctionDef) and n.name in ('task_revise','approve')]
            for f in funcs:f.decorator_list=[]
            self.assertEqual(len(funcs),2);ns={'engine':e};exec(compile(ast.Module(body=funcs,type_ignores=[]),'revision-handlers','exec'),ns)
            with self.assertRaisesRegex(ValueError,'STALE_TASK_REVISION'):await ns['approve'](t['id'],{})
            with self.assertRaisesRegex(ValueError,'INVALID_PLAN'):await ns['task_revise'](t['id'],{'authorized':True})
            r=await ns['task_revise'](t['id'],{'revision_id':t['task_record']['revision_id'],'goal':'new goal','plan':self.changed(t)});self.assertEqual(r['status'],'review');self.assertEqual(e.tools.calls,[])
            with self.assertRaisesRegex(ValueError,'STALE_TASK_REVISION'):await ns['approve'](t['id'],{'revision_id':t['task_record']['revision_id']})
            await e.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
if __name__=='__main__':unittest.main()
