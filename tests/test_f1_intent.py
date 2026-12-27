import pytest
from agent.core import Engine
from agent.foundation import Foundation
from agent.live_tools import LiveTools

@pytest.mark.asyncio
async def test_intent_correction_side_question_and_restart(tmp_path):
 e=Engine(tmp_path);f=Foundation(e.db)
 f.capture('session',1,'Clear recipient and set subject to Proposal; preserve body')
 first=f.record('session',1,{'transition':'new','goal':'Revise selected draft','operations':[{'target':'recipient','operation':'clear'},{'target':'subject','operation':'replace','value':'Proposal'}],'constraints':['Preserve body']})['goal']
 assert first['operations'][0]['value']==''
 f.capture('session',2,'What time is it?');assert f.record('session',2,{'transition':'side_question'})['goal']==first
 f.capture('session',3,'Change subject to Revised Proposal')
 corrected=f.record('session',3,{'transition':'correction','operations':[{'target':'subject','operation':'replace','value':'Revised Proposal'}]})['goal']
 assert corrected['id']==first['id'] and len(corrected['operations'])==2
 assert corrected['operations'][0]['value']=='' and corrected['constraints']==['Preserve body']
 await e.close();e=Engine(tmp_path);f=Foundation(e.db);assert f.current()['id']==first['id'];assert f.current()['operations'][1]['value']=='Revised Proposal'
 assert f.context()['experiences'][0]['kind']=='observed_outcome'
 await e.close()

@pytest.mark.asyncio
async def test_source_validation_clear_and_new_goal(tmp_path):
 e=Engine(tmp_path);f=Foundation(e.db)
 with pytest.raises(ValueError,match='SOURCE_REQUIRED'):f.record('s',1,{'transition':'new','goal':'X'})
 f.capture('s',1,'Owner correction')
 with pytest.raises(ValueError,match='Clear'):f.record('s',1,{'transition':'new','goal':'X','operations':[{'target':'subject','operation':'clear','value':'Not empty'}]})
 with pytest.raises(ValueError,match='NO_ACTIVE'):f.record('s',1,{'transition':'correction'})
 g=f.record('s',1,{'transition':'new','goal':'First'})['goal'];f.record('s',1,{'transition':'cancel'});assert f.current()['status']=='cancelled'
 second=f.record('s',1,{'transition':'new','goal':'Second'})['goal'];assert second['id']!=g['id']
 await e.close()

@pytest.mark.asyncio
async def test_practice_isolated_restarts_and_no_replay(tmp_path):
 e=Engine(tmp_path);f=Foundation(e.db);run=f.practice('new');id=run['id'];assert run['fields']['subject']=='Old subject'
 for _ in range(4):run=f.practice('next',id)
 assert run['fields']=={'recipient':'','subject':'Revised Proposal','body':'Preserve this body'}
 assert run['step']==4 and f.practice('next',id)==run
 assert f.current() is None and all(x['simulated'] for x in f.context()['experiences'])
 await e.close();e=Engine(tmp_path);assert Foundation(e.db).practice('read',id)==run;await e.close()

@pytest.mark.asyncio
async def test_live_tool_exposes_persisted_intent(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);id=live.start()['id'];live.input(id,'Clear subject')
 r=await live.tool(id,'intent','record_task_intent',{'transition':'new','goal':'Clear subject','operations':[{'target':'subject','operation':'clear'}]})
 assert r['goal']['original_request']=='Clear subject'
 assert live.observations()['foundation']['goal']['operations'][0]['value']==''
 await live.end(id);await e.close()

def test_practice_api_authenticated_and_isolated(tmp_path):
 from fastapi.testclient import TestClient
 from agent.server import create_app
 with TestClient(create_app(tmp_path,token='test')) as c:
  assert c.post('/foundation/practice',json={'action':'new'}).status_code==401
  h={'X-Agent-Token':'test'}
  r=c.post('/foundation/practice',headers=h,json={'action':'new'});assert r.status_code==200
  id=r.json()['id']
  for _ in range(4):r=c.post('/foundation/practice',headers=h,json={'action':'next','id':id})
  assert r.json()['step']==4
  assert c.get('/foundation/context',headers=h).json()['goal'] is None
  assert not list((tmp_path/'Workspace').iterdir())
  assert c.post('/foundation/practice',headers=h,json={'action':'read','id':'../../bad'}).status_code==422
