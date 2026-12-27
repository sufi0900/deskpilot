import ast,asyncio,copy,tempfile,unittest
from pathlib import Path
from agent.contracts import Plan
from test_startup_migration import engine_class,ROOT

class Tools:
    calls=0
    def preflight(self,plan):pass
    async def close(self):pass

class ReconciliationTests(unittest.TestCase):
    def seed(self,root,status='interrupted'):
        Engine=engine_class();Engine.start.__globals__['Plan']=Plan;e=Engine(root,tools=Tools());t=e.save_plan(Plan(summary='Two reads',steps=[{'tool':'windows.list'},{'tool':'windows.list'}]),'Read','fixture');rev=t['task_record']['revision_id'];t.update(status=status,reconciliation='required',log=[{'action_id':'one','revision_id':rev,'step_index':0,'tool':'windows.list','status':'completed','output':{'execution_contract':{'requested_satisfied':True,'evidence':{'verified':True}}}},{'action_id':'two','revision_id':rev,'step_index':1,'tool':'windows.list','status':'uncertain'}]);e.store(t);return e,t
    def test_review_is_read_only_and_hold_keeps_proof_and_uncertainty(self):
        async def run(root):
            e,t=self.seed(root);before=e.db.execute('SELECT data FROM tasks').fetchall();v=e.reconciliation_view(t['id']);self.assertEqual(e.db.execute('SELECT data FROM tasks').fetchall(),before);self.assertEqual([x['state'] for x in v['operations']],['verified','uncertain']);self.assertFalse(v['execution_authorized'])
            out=e.reconcile(t['id'],snapshot=v['snapshot'],decision='hold');s=out['task'];self.assertEqual(s['status'],'interrupted');self.assertEqual(s['log'],t['log']);self.assertTrue(out['review']['uncertain_effects_remain']);self.assertEqual(s['task_record']['progress']['verified_steps'],1);self.assertFalse(s['task_record']['outcome']['requested_satisfied']);self.assertEqual(e.tools.calls,0);self.assertEqual(e.task_context()['active_task']['task_record']['recovery']['decision'],'hold');await e.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
    def test_close_retains_uncertainty_persists_and_cannot_replay(self):
        async def run(root):
            e,t=self.seed(root);v=e.reconciliation_view(t['id']);out=e.reconcile(t['id'],snapshot=v['snapshot'],decision='abandon');s=out['task'];self.assertEqual(s['status'],'cancelled');self.assertEqual(s['log'],t['log']);self.assertTrue(out['review']['uncertain_effects_remain']);self.assertFalse(out['review']['eligible']);self.assertFalse(s['task_record']['outcome']['requested_satisfied']);self.assertFalse(s['recovery_decisions'][0]['effects_rolled_back'])
            with self.assertRaisesRegex(ValueError,'cannot be replayed'):e.start(t['id'])
            await e.close();e=engine_class()(root,tools=Tools());self.assertEqual(e.get(t['id'])['recovery_decisions'][0]['decision'],'abandon');self.assertEqual(e.tools.calls,0);await e.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
    def test_stale_and_duplicate_snapshot_cannot_record_decisions(self):
        async def run(root):
            e,t=self.seed(root);v=e.reconciliation_view(t['id']);t['error']='new observation';e.store(t)
            with self.assertRaisesRegex(ValueError,'STALE_RECONCILIATION'):e.reconcile(t['id'],snapshot=v['snapshot'],decision='hold')
            v=e.reconciliation_view(t['id']);e.reconcile(t['id'],snapshot=v['snapshot'],decision='hold')
            with self.assertRaisesRegex(ValueError,'STALE_RECONCILIATION'):e.reconcile(t['id'],snapshot=v['snapshot'],decision='hold')
            self.assertEqual(len(e.get(t['id'])['recovery_decisions']),1);await e.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
    def test_busy_successful_and_invalid_decisions_are_denied(self):
        async def run(root):
            e,t=self.seed(root);v=e.reconciliation_view(t['id'])
            for decision in ['resume','retry','verify',{},None]:
                with self.assertRaisesRegex(ValueError,'INVALID_RECOVERY_DECISION'):e.reconcile(t['id'],snapshot=v['snapshot'],decision=decision)
            e.planning=True
            with self.assertRaisesRegex(ValueError,'TASK_BUSY'):e.reconcile(t['id'],snapshot=v['snapshot'],decision='hold')
            e.planning=False;t['status']='completed';e.store(t)
            with self.assertRaisesRegex(ValueError,'NOT_ELIGIBLE'):e.reconcile(t['id'],snapshot=e.reconciliation_view(t['id'])['snapshot'],decision='abandon')
            await e.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
    def test_actual_server_handlers_delegate_and_validate_body(self):
        async def run(root):
            e,t=self.seed(root);tree=ast.parse((ROOT/'agent/server.py').read_text());funcs=[copy.deepcopy(n) for n in ast.walk(tree) if isinstance(n,ast.AsyncFunctionDef) and n.name in ('task_reconciliation','task_reconcile')]
            self.assertEqual(len(funcs),2)
            for f in funcs:f.decorator_list=[]
            namespace={'engine':e};exec(compile(ast.Module(body=funcs,type_ignores=[]),'server-reconciliation-handlers','exec'),namespace)
            v=await namespace['task_reconciliation'](t['id']);out=await namespace['task_reconcile'](t['id'],{'snapshot':v['snapshot'],'decision':'hold'});self.assertEqual(out['task']['recovery_decisions'][-1]['decision'],'hold')
            with self.assertRaisesRegex(ValueError,'INVALID_RECOVERY_DECISION'):await namespace['task_reconcile'](t['id'],{'snapshot':v['snapshot'],'decision':'hold','authorized':True})
            await e.close()
        with tempfile.TemporaryDirectory() as root:asyncio.run(run(root))
if __name__=='__main__':unittest.main()
