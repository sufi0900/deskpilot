import pytest
from agent.core import Engine
from agent.live_tools import LiveTools
from agent.task_status import is_status_question

@pytest.mark.parametrize('text',['Achcha bhai, kaam kahan tak pahuncha hai?','Where did we get to?','What happened?','Any progress?','What happened when you tried to open the page?'])
def test_status_question(text):assert is_status_question(text)
@pytest.mark.parametrize('text',['Continue the task','What happened? Now open Gmail','Open Gmail and tell me its status','Any progress? Retry it.'])
def test_mixed_actions_are_not_silent_status(text):assert not is_status_question(text)
@pytest.mark.asyncio
async def test_status_does_not_resume_or_write_and_reports_real_blocker(tmp_path):
 e=Engine(tmp_path);l=LiveTools(e);sid=l.start(structured=True)['id'];l.input(sid,'Research keyword alpha')
 await l.tool(sid,'goal','record_task_intent',{'transition':'new','goal':'Research keyword alpha','operations':[{'target':'keyword','operation':'replace','value':'alpha'}]})
 l.task_brief.save(l.active,l.foundation.current(),{'status':'blocked','errorCode':'PERMISSION_REQUIRED','message':'Enable personal tab control in the Chrome extension and refresh its connection.'})
 goal=l.foundation.current();l.active['brief_outcome']={'status':'blocked','errorCode':'PERMISSION_REQUIRED'}
 r=l.input(sid,'Achcha bhai, kaam kahan tak pahuncha hai?')
 assert r['status_report']['status_only'];assert 'not enabled' in r['status_report']['message'];assert 'alpha' in r['status_report']['message']
 result=await l.tool(sid,'wrong-write','propose_plan',{'summary':'Unwanted','steps':[{'tool':'folder.create','target':'MustNotExist'}]})
 assert result['status_only'] and not (tmp_path/'Workspace'/'MustNotExist').exists();assert l.foundation.current()['id']==goal['id']
 result=await l.tool(sid,'wrong-intent','record_task_intent',{'transition':'new','goal':'Forget alpha'})
 assert result['status_only'] and l.foundation.current()['goal']==goal['goal']
 again=l.input(sid,'Any progress?');assert again['status_report']['progress']['blocker']=='PERMISSION_REQUIRED'
 l.input(sid,'Continue the task');assert not l.active['status_only']
 await l.end(sid);await e.close()
