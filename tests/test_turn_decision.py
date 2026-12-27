import pytest
from agent.core import Engine
from agent.live_tools import LiveTools

@pytest.mark.asyncio
async def test_capability_gate_shared_domains_no_goal_or_inventory(tmp_path,monkeypatch):
 e=Engine(tmp_path);live=LiveTools(e);id=live.start(intent_gate=True)['id']
 try:
  live.input(id,'Can you open a browser?')
  before=live.task_brief.latest()
  def forbidden(*a,**k):raise AssertionError('A question triggered private workspace discovery')
  monkeypatch.setattr(e.tools,'browser_tabs',forbidden)
  blocked=await live.tool(id,'nav0','navigate_browser',{})
  assert blocked['errorCode']=='TURN_INTENT_REQUIRED' and live.foundation.current() is None
  decision=await live.tool(id,'classify','classify_owner_turn',{'kind':'capability'})
  assert decision['kind']=='capability'
  cases=[('navigate_browser',{}),('workspace_state',{}),('open_owner_folder',{'location':'documents'}),('open_pc_settings',{'page':'storage'}),('prepare_file_action',{'action':'mkdir','source':'new'}),('record_task_intent',{'transition':'new','goal':'Open browser'})]
  for i,(tool,args) in enumerate(cases):assert (await live.tool(id,'blocked'+str(i),tool,args))['errorCode']=='TURN_NOT_ACTION'
  assert live.foundation.current() is None and live.task_brief.latest()==before
  await live.tool(id,'answer','publish_assistant_text',{'text':'Yes, I can help with permitted browser tasks.'})
  assert live.task_brief.latest()==before
  with pytest.raises(ValueError,match='CONFLICT'):await live.tool(id,'escalate','classify_owner_turn',{'kind':'action','source_excerpt':'open a browser'})
  assert live.task_brief.latest()==before
 finally:await live.end(id);await e.close()

@pytest.mark.asyncio
async def test_action_exact_source_new_turn_and_stream_revision(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);id=live.start(intent_gate=True)['id']
 try:
  live.input(id,'Please open Gmail now.')
  with pytest.raises(ValueError,match='SOURCE_REQUIRED'):await live.tool(id,'bad','classify_owner_turn',{'kind':'action','source_excerpt':'delete files'})
  decision=await live.tool(id,'decision','classify_owner_turn',{'kind':'action','source_excerpt':'open Gmail now'})
  assert decision['kind']=='action'
  from agent.turn_decision import gate
  assert gate(live.active,'navigate_browser') is None
  live.input(id,'Please open Gmail now, in the work profile.',turn_id=live.active['turn'])
  assert gate(live.active,'navigate_browser')['errorCode']=='TURN_INTENT_REQUIRED'
  await live.tool(id,'revised','classify_owner_turn',{'kind':'action','source_excerpt':'open Gmail now'})
  assert gate(live.active,'navigate_browser') is None
  await live.tool(id,'downgrade','classify_owner_turn',{'kind':'clarification'})
  assert gate(live.active,'navigate_browser')['errorCode']=='TURN_NOT_ACTION'
  live.input(id,'Could you help me organize files?')
  assert gate(live.active,'prepare_file_action')['errorCode']=='TURN_INTENT_REQUIRED'
  with pytest.raises(ValueError,match='Old decisions'):await live.tool(id,'decision','classify_owner_turn',{'kind':'action','source_excerpt':'open Gmail now'})
  await live.tool(id,'capability','classify_owner_turn',{'kind':'capability'})
  assert gate(live.active,'prepare_file_action')['errorCode']=='TURN_NOT_ACTION'
 finally:await live.end(id);await e.close()
