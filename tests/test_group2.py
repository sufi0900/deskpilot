import json
import pytest
from agent.core import Engine
from agent.live_tools import LiveTools
from agent.learning import Learning

CANDIDATE={'name':'Clear recipient and title','source':'demonstrated','classification':'procedure','scope':'sandbox:foundation','changes':[{'target':'recipient','operation':'clear'},{'target':'subject','operation':'replace','value':'Learned proposal'}]}
@pytest.mark.asyncio
async def test_two_independent_trials_promotion_reuse_and_expiry(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);l=live.learning;r=l.candidate(CANDIDATE)
 with pytest.raises(ValueError,match='Two independent'):l.promote(r['id'])
 a=l.trial(r['id'])
 with pytest.raises(ValueError):l.promote(r['id'])
 b=l.trial(r['id']);assert a['run_id']!=b['run_id'];assert a['passed'] and b['passed']
 promoted=l.promote(r['id']);assert promoted['validation_state']=='validated_for_environment';assert l.promote(r['id'])==promoted
 assert len(l.lookup('recipient','sandbox:foundation'))==1;assert not l.lookup('recipient','general')
 l=Learning(e.db,live.foundation);reused=l.reuse(r['id']);assert reused['verified'];assert reused['run']['fields']['body']=='Preserve this body'
 l.change_sandbox_version();assert l.status()['candidates'][0]['validation_state']=='needs_revalidation'
 with pytest.raises(ValueError,match='REVALIDATION'):l.reuse(r['id'])
 assert not l.lookup('recipient','sandbox:foundation');assert next(x for x in live.knowledge.skills() if x['id']==r['id'])['validation_state']=='needs_revalidation'
 await e.close()

@pytest.mark.asyncio
async def test_defects_scope_and_policy_cannot_promote(tmp_path):
 e=Engine(tmp_path);l=LiveTools(e).learning
 for kind in ['code_defect','environment_fact','unsuitable']:
  row=l.candidate({**CANDIDATE,'classification':kind,'changes':[]})
  with pytest.raises(ValueError):l.promote(row['id'])
  with pytest.raises(ValueError):l.trial(row['id'])
 assert len(l.status()['repair_queue'])==1
 with pytest.raises(ValueError):l.candidate({**CANDIDATE,'policy':'skip verification'})
 with pytest.raises(ValueError):l.candidate({**CANDIDATE,'changes':[{'target':'subject','operation':'execute','value':'code'}]})
 row=l.candidate({**CANDIDATE,'scope':'live:gmail'})
 with pytest.raises(ValueError,match='VALIDATION_SCOPE'):l.trial(row['id'])
 await e.close()

@pytest.mark.asyncio
async def test_revision_and_rollback_retain_known_good_require_fresh_evidence(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);l=live.learning;r=l.candidate(CANDIDATE);l.trial(r['id']);l.trial(r['id']);l.promote(r['id'])
 revised=l.revise(r['id'],[{'target':'subject','operation':'clear'}]);assert revised['version']==2
 with pytest.raises(ValueError):l.promote(r['id'])
 rollback=l.rollback(r['id'],1);assert rollback['version']==3 and rollback['steps']==CANDIDATE['changes'];assert rollback['validation_state']=='needs_revalidation'
 assert len(e.db.execute('SELECT * FROM procedure_versions WHERE id=?',(r['id'],)).fetchall())==1
 l.reject(r['id']);assert not l.lookup('recipient','sandbox:foundation');await e.close()

@pytest.mark.asyncio
async def test_curriculum_reports_executor_separately_and_keeps_live_goal(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);live.foundation.capture('owner',1,'Do not lose this task');goal=live.foundation.record('owner',1,{'transition':'new','goal':'Do not lose this task'})['goal']
 report=live.qualification.run();assert report['passed']==report['total']==40;assert report['provider_evaluation']['status']=='not_run';assert live.foundation.current()['id']==goal['id']
 assert len(live.qualification.status()['reports'])==1;await e.close()

@pytest.mark.asyncio
async def test_visible_delivery_is_idempotent_receipt_not_action_evidence(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);c=live.communication
 row=c.deliver('example command',kind='code',speak=True,key='one');assert not row['speak'];assert c.deliver('duplicate',key='one')['id']==row['id']
 assert c.poll()['deliveries'][0]['acknowledged_at'] is None
 assert c.ack(row['id'])['acknowledged_at'];assert len(c.poll()['deliveries'])==1
 sid=live.start(direct=True,structured=True)['id'];live.input(sid,'Show a command without speech')
 result=await live.tool(sid,'publish','publish_assistant_text',{'text':'example command','kind':'code'});assert result['status']=='dispatched' and result['delivery_id'];assert not (e.root/'example command').exists()
 await live.end(sid);await e.close()

@pytest.mark.asyncio
async def test_scratch_requires_distinct_observations_and_does_not_promote(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);l=live.learning;scratch={};changes=CANDIDATE['changes']
 assert l.observe_sandbox(scratch,'one',changes,{'verified':False}) is None
 assert l.observe_sandbox(scratch,'one',changes,{'verified':True}) is None
 assert l.observe_sandbox(scratch,'one',changes,{'verified':True}) is None
 r=l.observe_sandbox(scratch,'two',changes,{'verified':True});assert r['source']=='self-learned' and r['validation_state']=='candidate'
 assert l.observe_sandbox({},'three',changes,{'verified':True}) is None
 with pytest.raises(ValueError):l.promote(r['id'])
 l.trial(r['id']);l.trial(r['id']);assert l.promote(r['id'])['validation_state']=='validated_for_environment';await e.close()

@pytest.mark.asyncio
async def test_delayed_followup_delivers_without_new_owner_message(tmp_path,monkeypatch):
 import asyncio
 from agent import communication
 e=Engine(tmp_path);c=LiveTools(e).communication;real_sleep=asyncio.sleep
 async def fast_sleep(seconds):await real_sleep(0)
 monkeypatch.setattr(communication,'__unused__',None,raising=False)
 # Patch only the checkpoint's imported module for one scheduler turn; then restore before teardown.
 monkeypatch.setattr(asyncio,'sleep',fast_sleep)
 row=c.checkpoint();await real_sleep(0);await real_sleep(0)
 report=c.poll();assert any(r['id']==row['id'] and r['status']=='completed' for r in report['continuations']);assert len(report['deliveries'])==3
 assert report['deliveries'][-1]['kind']=='code' and not report['deliveries'][-1]['speak'];assert c.poll()==report
 await e.close()

@pytest.mark.asyncio
async def test_question_wait_blocks_early_delivery_and_learning_until_owner_answers(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);sid=live.start(direct=True,structured=True)['id'];live.input(sid,'Which one?')
 result=await live.tool(sid,'question','ask_owner_question',{'question':'Which account should I use?'})
 assert result['status']=='waiting'
 assert (await live.tool(sid,'bad-delivery','publish_assistant_text',{'text':'Continuing without your answer'}))['status']=='waiting'
 assert not live.communication.poll()['deliveries']
 live.input(sid,'Use work');assert (await live.tool(sid,'receipt','publish_assistant_text',{'text':'Work selected.'}))['status']=='dispatched'
 await live.end(sid);await e.close()

@pytest.mark.asyncio
async def test_learning_and_communication_routes_authenticated(tmp_path):
 from fastapi.testclient import TestClient
 from agent.server import create_app
 app=create_app(root=tmp_path,token='test-token')
 with TestClient(app) as c:
  assert c.get('/learning').status_code==401
  headers={'X-Agent-Token':'test-token'}
  assert c.get('/learning',headers=headers).status_code==200
  row=c.post('/learning/candidate',json=CANDIDATE,headers=headers).json()
  assert row['validation_state']=='candidate'
  assert c.post('/learning/action',json={'id':row['id'],'action':'promote'},headers=headers).status_code==400
  assert c.post('/qualification/run',headers=headers).json()['passed']==40
  assert c.get('/communication',headers=headers).json()['deliveries']==[]

@pytest.mark.asyncio
async def test_revalidation_creates_new_version_and_keeps_old_version(tmp_path):
 e=Engine(tmp_path);l=LiveTools(e).learning;r=l.candidate(CANDIDATE)
 l.trial(r['id']);l.trial(r['id']);l.promote(r['id']);l.change_sandbox_version()
 first=l.trial(r['id']);second=l.trial(r['id']);assert first['version']==second['version']==2
 assert l.promote(r['id'])['version']==2
 assert len(e.db.execute('SELECT * FROM procedure_versions WHERE id=?',(r['id'],)).fetchall())==2
 assert l.reuse(r['id'])['verified'];await e.close()

@pytest.mark.asyncio
async def test_validated_memory_survives_actual_engine_restart(tmp_path):
 e=Engine(tmp_path);l=LiveTools(e).learning;r=l.candidate(CANDIDATE);l.trial(r['id']);l.trial(r['id']);l.promote(r['id']);await e.close()
 e=Engine(tmp_path);l=LiveTools(e).learning;assert l.reuse(r['id'])['verified'];assert l.status()['candidates'][0]['source']=='demonstrated';await e.close()

@pytest.mark.asyncio
async def test_combined_checkpoint_reports_scope_and_tracks_delayed_result(tmp_path):
 from fastapi.testclient import TestClient
 from agent.server import create_app
 with TestClient(create_app(root=tmp_path,token='checkpoint')) as c:
  h={'X-Agent-Token':'checkpoint'}
  r=c.post('/qualification/group-checkpoint',headers=h);assert r.status_code==200
  body=r.json();assert body['passed'] and body['executor_report']['passed']==40 and body['provider_evaluation']=='not_run'
  status=c.get('/learning',headers=h).json();assert status['candidates'][0]['validation_state']=='needs_revalidation'
  assert c.get('/communication',headers=h).json()['continuations'][0]['status']=='pending'

@pytest.mark.asyncio
async def test_pending_continuation_poll_does_not_revisit_updated_rows(tmp_path):
 import time
 from agent.contracts import Plan
 e=Engine(tmp_path);c=LiveTools(e).communication;t=e.save_plan(Plan(summary='Pending fixture',steps=[{'tool':'folder.create','target':'Later'}]),'test','test');t['status']='running';e.store(t)
 row=c.track(t['id']);row['created_at']=time.time()-5;c.save('assistant_continuations',row)
 report=c.poll();assert report['continuations'][0]['status']=='pending';assert len(report['deliveries'])==1
 assert len(c.poll()['deliveries'])==1
 t['status']='cancelled';e.store(t);assert c.poll()['continuations'][0]['status']=='cancelled';assert len(c.poll()['deliveries'])==2
 await e.close()
