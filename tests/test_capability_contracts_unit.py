import asyncio,copy,json,tempfile,unittest
from pathlib import Path
from agent.capabilities import registry_snapshot,plan_admission,validate_step_binding
from agent.task_records import sync_task_record
from agent.contracts import Plan
from test_startup_migration import engine_class

class CapabilityTests(unittest.TestCase):
    def task(self):return {'id':'a'*24,'prompt':'Read fixture','plan':{'summary':'Read','steps':[{'tool':'windows.list','target':'','text':''}]},'status':'review','log':[]}
    def admitted(self):
        t=self.task();binding=plan_admission(t);t['start_receipt']={'revision_id':binding['revision_id'],'capability_binding':binding};return t
    def test_registry_separates_registration_eligibility_availability_permission(self):
        s=registry_snapshot(channel='text_chat');self.assertEqual(len(s['operations']),60);self.assertTrue(all(o['registered'] and not o['channel_eligible'] and not o['execution_authorized'] and o['availability']=='not_checked' and o['permission']=='not_checked' for o in s['operations']))
        with self.assertRaisesRegex(ValueError,'CHANNEL_BLOCKED'):plan_admission(self.task(),channel='text_chat')
    def test_unchanged_revision_target_change_and_unknown_operation(self):
        t=self.admitted();self.assertEqual(validate_step_binding(t,0)['capability_id'],'windows.list')
        t['plan']['steps'][0]['target']='other-target'
        with self.assertRaisesRegex(ValueError,'STALE_TASK_REVISION'):validate_step_binding(t,0)
        t=self.task();t['plan']['steps'][0]['tool']='arbitrary.shell'
        with self.assertRaisesRegex(ValueError,'UNKNOWN_CAPABILITY'):plan_admission(t)
    def test_missing_and_wrong_channel_receipt(self):
        with self.assertRaisesRegex(ValueError,'BINDING_MISSING'):validate_step_binding(self.task(),0)
        t=self.admitted();t['start_receipt']['capability_binding']['channel']='text_chat'
        with self.assertRaisesRegex(ValueError,'STALE_TASK_REVISION'):validate_step_binding(t,0)
    def test_registry_revision_and_invalid_contract(self):
        data=json.loads((Path(__file__).parents[1]/'tool-registry.json').read_text())
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'registry.json';p.write_text(json.dumps(data));t=self.task();b=plan_admission(t,path=p);t['start_receipt']={'capability_binding':b}
            data['version']='changed';p.write_text(json.dumps(data))
            with self.assertRaisesRegex(ValueError,'REGISTRY_CHANGED'):validate_step_binding(t,0,path=p)
            data['operations'][0].pop('contract');p.write_text(json.dumps(data))
            with self.assertRaisesRegex(ValueError,'INVALID_CAPABILITY_REGISTRY'):registry_snapshot(p)
    def test_actual_engine_blocks_mutated_plan_before_adapter(self):
        class Tools:
            calls=0
            def preflight(self,plan):pass
            async def run(self,step):self.calls+=1;return {'windows':[]}
            async def close(self):pass
        async def run(d):
            Engine=engine_class();Engine.start.__globals__['Plan']=Plan
            tools=Tools();e=Engine(d,tools=tools);t=e.save_plan(Plan(summary='Read',steps=[{'tool':'windows.list'}]),'Read','fixture');t=e.start(t['id']);t['prompt']='Mutated before worker dispatch';await e.runner
            saved=e.get(t['id']);self.assertEqual(tools.calls,0);self.assertEqual(saved['status'],'failed');self.assertEqual(saved['log'],[]);self.assertIn('STALE_TASK_REVISION',saved['error']);self.assertEqual(saved['error_code'],'STALE_TASK_REVISION');await e.close()
        with tempfile.TemporaryDirectory() as d:asyncio.run(run(d))

    def test_blocked_second_step_preserves_first_verified_operation(self):
        class Tools:
            calls=0
            def preflight(self,plan):pass
            async def run(self,step):
                self.calls+=1;self.task['prompt']='Changed during first operation';return {'windows':[]}
            async def close(self):pass
        async def run(d):
            Engine=engine_class();Engine.start.__globals__['Plan']=Plan
            tools=Tools();e=Engine(d,tools=tools);t=e.save_plan(Plan(summary='Two reads',steps=[{'tool':'windows.list'},{'tool':'windows.list'}]),'Read','fixture');tools.task=e.start(t['id']);await e.runner
            saved=e.get(t['id']);self.assertEqual(tools.calls,1);self.assertEqual(saved['status'],'failed');self.assertEqual(saved['log'][0]['status'],'completed');self.assertTrue(saved['log'][0]['output']['execution_contract']['requested_satisfied']);await e.close()
        with tempfile.TemporaryDirectory() as d:asyncio.run(run(d))
    def test_checkpoint_read_resume_uses_fresh_binding_without_write_replay(self):
        class Tools:
            calls=[]
            def path(self,target):return Path(target)
            def preflight(self,plan):pass
            async def run(self,step):self.calls.append(step.tool);return {'verified':True,'text':'fixture'}
            async def close(self):pass
        async def run(d):
            Engine=engine_class();Engine.start.__globals__['Plan']=Plan
            tools=Tools();tools.calls=[];e=Engine(d,tools=tools);t=e.create_fixture();await e.runner
            self.assertEqual(e.get(t['id'])['status'],'waiting');e.resume_fixture(t['id']);await e.runner
            saved=e.get(t['id']);self.assertEqual(tools.calls,['file.write','file.read']);self.assertEqual(saved['task_record']['state'],'succeeded');self.assertEqual(saved['start_receipt']['source'],'legacy_fixture_read_resume');await e.close()
        with tempfile.TemporaryDirectory() as d:asyncio.run(run(d))

if __name__=='__main__':unittest.main()
