import pytest
from agent.core import Engine
from agent.live_tools import LiveTools

@pytest.mark.asyncio
async def test_publication_is_delivery_not_action_completion(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);id=live.start()['id']
 try:
  live.input(id,'How can you help me?')
  result=await live.tool(id,'publish','publish_assistant_text',{'text':'I can help answer questions.'})
  assert result['status']=='dispatched' and 'verified' not in result
  assert 'normal response' in result['next_step'] and 'selected reply language' in result['next_step']
  assert await live.tool(id,'publish','publish_assistant_text',{'text':'I can help answer questions.'})==result
  assert len(live.communication.poll()['deliveries'])==1
  live.communication.ack(result['delivery_id'])
  assert live.communication.poll()['deliveries'][0]['acknowledged_at']
  assert not e.db.execute('SELECT id FROM tasks').fetchall()
 finally:await live.end(id);await e.close()
