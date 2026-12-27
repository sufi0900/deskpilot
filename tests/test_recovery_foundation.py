import types
import pytest
from agent.desktop_workflow import fill_window
from agent.core import Engine
from agent.live_tools import LiveTools

@pytest.mark.asyncio
async def test_native_fill_resolves_and_observes_in_order():
 import asyncio
 events=[]
 rows=[{'handle':1,'pid':2,'title':'Untitled - Notepad'}]
 async def action(tool,target):events.append(tool);assert target=='hwnd:1:2'
 async def run(tool,target,text=''):
  events.append(tool)
  if tool=='desktop.observe':return {'controls':[{'ref':'win-ref','name':'Editor','can_fill':True}]}
  assert target=='win-ref' and text==''
  return {'verified':True}
 t=types.SimpleNamespace(input_lock=asyncio.Lock(),windows=lambda:(None,rows),window_action=action,desktop=types.SimpleNamespace(run=run))
 assert (await fill_window(t,'Notepad','',''))['verified']
 assert events==['window.activate','desktop.observe','desktop.fill']
 rows.append({'handle':3,'pid':4,'title':'Other - Notepad'})
 with pytest.raises(ValueError,match='WINDOW_AMBIGUOUS'):await fill_window(t,'Notepad','','x')
 assert len(events)==3

@pytest.mark.asyncio
async def test_goal_separate_from_action_focus(tmp_path):
 e=Engine(tmp_path);live=LiveTools(e);sid=live.start()['id'];live.input(sid,'Clear subject and body')
 await live.tool(sid,'goal','set_current_goal',{'goal':'Clear Draft B subject and body'})
 from agent.contracts import Plan
 e.save_plan(Plan(summary='Inspect tabs',steps=[{'tool':'browser.tabs'}]),'Read tabs','test')
 assert live.observations()['conversation_goal']['text']=='Clear Draft B subject and body'
 assert live.observations()['current_owner_requests'][-1]['text']=='Clear subject and body'
 assert 'Clear Draft B' in e.db.execute("SELECT value FROM task_scope WHERE key='conversation_goal'").fetchone()[0]
 await e.close()
