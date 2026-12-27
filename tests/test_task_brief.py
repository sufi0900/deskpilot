import pytest
from agent.core import Engine
from agent.live_tools import LiveTools
@pytest.mark.asyncio
async def test_brief_preserves_inputs_across_failure_and_restart(tmp_path):
 e=Engine(tmp_path);l=LiveTools(e);sid=l.start()['id'];l.input(sid,'Research the exact keyword blue widgets in Ahrefs')
 l.input(sid,'Please retry without changing the keyword')
 with pytest.raises(ValueError):await l.tool(sid,'bad','navigate_browser',{'action':'open_new'})
 saved=l.task_brief.latest();assert saved['owner_requests'][0]['text']=='Research the exact keyword blue widgets in Ahrefs';assert saved['last_outcome']['status']=='blocked'
 await l.end(sid);await e.close()
 e=Engine(tmp_path);l=LiveTools(e);sid=l.start()['id'];brief=l.task_brief.context(l.active,l.foundation.current());assert brief['current_goal'] is None;assert brief['previous_session']['owner_requests'][0]['text'].endswith('in Ahrefs');assert 'historical' in brief['rules'];assert not l.active.get('navigation_choices')
 await l.end(sid);await e.close()
@pytest.mark.asyncio
async def test_brief_is_context_not_action_or_permission(tmp_path):
 e=Engine(tmp_path);l=LiveTools(e);sid=l.start()['id'];result=l.input(sid,'Set recipient to test@example.invalid');assert result['saved'];assert result['task_brief']['current_goal'] is None
 l.input(sid,'Actually use corrected@example.invalid');assert l.task_brief.latest()['owner_requests'][-1]['text']=='Actually use corrected@example.invalid'
 await l.end(sid);await e.close()
