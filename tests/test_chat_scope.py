import pytest
from agent.core import Engine
from agent.live_tools import LiveTools
from agent.task_recall import TaskRecall
A='a'*24;B='b'*24
@pytest.mark.asyncio
async def test_chat_context_separation_busy_gate_and_restart(tmp_path):
 e=Engine(tmp_path);l=LiveTools(e);l.chat_scope.switch(A)
 sid=l.start()['id'];l.input(sid,'Research exact alpha keyword')
 r=await l.tool(sid,'goal','record_task_intent',{'transition':'new','goal':'Research alpha','operations':[{'target':'keyword','operation':'replace','value':'alpha'}]});gid=r['goal']['id']
 with pytest.raises(ValueError,match='CHAT_BUSY'):l.chat_scope.switch(B)
 await l.end(sid);l.chat_scope.switch(B)
 assert l.foundation.current() is None and not l.context.get('requests') and l.task_brief.latest() is None
 assert not TaskRecall(l.foundation).find('alpha')['matches']
 with pytest.raises(ValueError,match='different conversation'):TaskRecall(l.foundation).resume('s',1,gid)
 sid=l.start()['id'];assert not l.observations()['resume_context']['requests'];l.input(sid,'Research beta');await l.end(sid)
 l.chat_scope.switch(A);assert l.foundation.current()['id']==gid and l.context['requests']==['Research exact alpha keyword']
 assert l.task_brief.latest()['owner_requests'][0]['text']=='Research exact alpha keyword'
 assert l.active is None and not e.db.execute("SELECT value FROM task_scope WHERE key='selected_browser_target'").fetchone()
 await e.close();e=Engine(tmp_path);l=LiveTools(e)
 assert l.chat_scope.id==A and l.context['requests']==['Research exact alpha keyword']
 l.chat_scope.switch(B);assert l.foundation.current() is None and l.context['requests']==['Research beta']
 await e.close()

@pytest.mark.asyncio
async def test_shared_data_is_context_not_authorization(tmp_path):
 e=Engine(tmp_path);l=LiveTools(e);l.chat_scope.switch(A)
 with pytest.raises(ValueError,match='scope'):l.start(chat_memory={'chat_id':B})
 sid=l.start(structured=True,chat_memory={'chat_id':A,'shared_notes':['The project is called Alpha']})['id'];l.input(sid,'Hello')
 assert l.observations()['chat_memory']['shared_notes']==['The project is called Alpha']
 r=await l.tool(sid,'write','propose_plan',{'summary':'Create','steps':[{'tool':'folder.create','target':'Unrequested'}]})
 assert r['errorCode']=='INTENT_REQUIRED';assert not (tmp_path/'Workspace'/'Unrequested').exists()
 await l.end(sid);await e.close()
