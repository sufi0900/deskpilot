import pytest
from agent.core import Engine
from agent.live_tools import LiveTools
from agent.task_recall import TaskRecall

@pytest.mark.asyncio
async def test_recall_retains_parameters_without_execution_target(tmp_path):
 e=Engine(tmp_path);l=LiveTools(e);sid=l.start()['id'];l.input(sid,'Research best video games')
 first=await l.tool(sid,'intent','record_task_intent',{'transition':'new','goal':'Research best video games','operations':[{'target':'keyword','operation':'replace','value':'best video games'}]})
 gid=first['goal']['id']
 for i in range(5):l.input(sid,'A side question '+str(i))
 assert TaskRecall(l.foundation).find('video games')['matches'][0]['id']==gid
 l.input(sid,'Resume that video game research')
 r=await l.tool(sid,'resume','resume_task_context',{'goal_id':gid})
 assert r['goal']['operations'][0]['value']=='best video games'
 assert not r['goal'].get('execution_target')
 assert (await l.tool(sid,'resume','resume_task_context',{'goal_id':gid}))['goal']['id']==r['goal']['id']
 await l.end(sid);await e.close()

@pytest.mark.asyncio
async def test_result_excerpt_requires_fresh_grounding(tmp_path):
 e=Engine(tmp_path);l=LiveTools(e);sid=l.start()['id'];l.input(sid,'Read the result')
 async def read(*args):return {'content':{'text':'Keyword best video games. Volume 1,000'}}
 e.tools.chrome.run=read
 r=await l.tool(sid,'result','report_browser_result',{'tab_id':1,'excerpts':['Volume 1,000']})
 assert r['result_observed'] and r['evidence']['kind']=='fresh_page_excerpts'
 with pytest.raises(ValueError,match='RESULT_NOT_GROUNDED'):
  await l.tool(sid,'invented','report_browser_result',{'tab_id':1,'excerpts':['Volume 9,000']})
 await l.end(sid);await e.close()
