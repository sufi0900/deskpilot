import asyncio,copy,json,sqlite3,tempfile,unittest
from pathlib import Path
from agent.task_records import sync_task_record
from test_startup_migration import engine_class

class TaskRecordTests(unittest.TestCase):
    def task(self):
        return {'id':'a'*24,'prompt':'Inspect a window','plan':{'summary':'Inspect','steps':[{'tool':'windows.list'}]},'status':'review','log':[]}
    def proof(self,t):
        record=sync_task_record(t)
        return {'action_id':'op1','step_index':0,'revision_id':record['revision_id'],'status':'completed','output':{'execution_contract':{'requested_satisfied':True,'evidence':{'verified':True}}}}
    def test_revision_identity_invalidates_old_start_without_rebinding_proof(self):
        t=self.task();r=sync_task_record(t);old=r['revision_id'];t['start_receipt']={'revision_id':old,'source':'legacy_engine_start_boundary'};t['log']=[self.proof(t)]
        t['plan']['steps'][0]['tool']='file.read';t['prompt']='Read file';r=sync_task_record(t)
        self.assertNotEqual(r['revision_id'],old);self.assertEqual(r['revisions'][0]['plan']['steps'][0]['tool'],'windows.list')
        self.assertEqual(r['authorization']['state'],'stale_revision');self.assertFalse(r['authorization']['execution_authorized']);self.assertEqual(r['progress']['verified_steps'],0)
        self.assertEqual(r['outcome']['operations'][0]['revision_id'],old)
    def test_legacy_completion_and_unbound_claims_never_become_verified(self):
        t=self.task();t.update(status='completed',log=[{'status':'completed','step_index':0,'output':{'execution_contract':{'requested_satisfied':True,'evidence':{'verified':True}}}}])
        r=sync_task_record(t);self.assertEqual(r['state'],'uncertain');self.assertFalse(r['outcome']['requested_satisfied'])
        t['log'][0]['output']['execution_contract']='malformed';sync_task_record(t)
    def test_bound_verified_outcome_and_uncertainty(self):
        t=self.task();t['log']=[self.proof(t)];t['status']='completed';r=sync_task_record(t)
        self.assertEqual(r['state'],'succeeded');self.assertTrue(r['outcome']['requested_satisfied']);self.assertTrue(r['outcome']['operations'][0]['evidence_ref'])
        t['cancellation_requested_at']=1;self.assertFalse(sync_task_record(t)['outcome']['requested_satisfied']);self.assertTrue(t['task_record']['cancellation']['requested']);t.pop('cancellation_requested_at')
        t['reconciliation']='required';self.assertFalse(sync_task_record(t)['outcome']['requested_satisfied'])
        t.update(status='cancelled');t['log'][0]['status']='uncertain';r=sync_task_record(t);self.assertEqual(r['state'],'cancelled');self.assertTrue(r['reconciliation_required']);self.assertFalse(r['cancellation']['effects_rolled_back'])
    def test_sqlite_engine_store_restart_and_context(self):
        with tempfile.TemporaryDirectory() as directory:
            Engine=engine_class();e=Engine(directory,tools=object());t=self.task();e.store(t);e.focus(t['id']);revision=t['task_record']['revision_id'];self.assertEqual(e.task_context()['active_task']['task_record']['revision_id'],revision)
            t['status']='running';t['log']=[{'action_id':'op1','revision_id':revision,'step_index':0,'status':'running'}];e.store(t);e.db.close();e.runtime_lease.close()
            e=Engine(directory,tools=object());restored=e.get(t['id']);self.assertEqual(restored['task_record']['revision_id'],revision);self.assertEqual(restored['status'],'interrupted');self.assertTrue(restored['task_record']['reconciliation_required']);self.assertEqual(restored['task_record']['outcome']['operations'][0]['state'],'uncertain');persisted=json.loads(e.db.execute('SELECT data FROM tasks WHERE id=?',(t['id'],)).fetchone()[0]);self.assertEqual(persisted['task_record']['state'],'uncertain');e.db.close();e.runtime_lease.close()
    def test_actual_engine_start_and_execution_bind_revision_without_new_permissions(self):
        from agent.contracts import Plan
        class ReadTools:
            def preflight(self,plan):pass
            async def run(self,step):return {'windows':[]}
            async def close(self):pass
        async def scenario(directory):
            Engine=engine_class();Engine.start.__globals__['Plan']=Plan
            e=Engine(directory,tools=ReadTools())
            task=e.save_plan(Plan(summary='Inspect windows fixture',steps=[{'tool':'windows.list'}]),'Inspect fixture','fixture')
            e.start(task['id']);await e.runner
            saved=e.get(task['id']);record=saved['task_record']
            self.assertEqual(record['state'],'succeeded');self.assertEqual(record['progress']['verified_steps'],1)
            self.assertEqual(saved['log'][0]['revision_id'],record['revision_id'])
            self.assertEqual(record['authorization']['state'],'legacy_start_boundary_recorded');self.assertFalse(record['authorization']['execution_authorized'])
            with self.assertRaises(ValueError):e.start(task['id'])
            await e.close()
        with tempfile.TemporaryDirectory() as directory:asyncio.run(scenario(directory))
    def test_unknown_future_record_is_not_silently_replaced(self):
        t=self.task();t['task_record']={'schema_version':99};before=copy.deepcopy(t)
        with self.assertRaises(ValueError):sync_task_record(t)
        self.assertEqual(t,before)

if __name__=='__main__':unittest.main()
